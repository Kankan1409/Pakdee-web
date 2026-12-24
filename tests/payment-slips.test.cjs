const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// กฎความเป็นเจ้าของสาขาตัวจริง (ไม่ mock) — ใช้ร่วมกับหน้าเว็บ
function loadBranchOwnership() {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/branch-ownership.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports });
  return exports;
}

/** กุญแจเข้าใช้งาน + กุญแจ dev ตัวจริง */
function loadServerAuth(file, env) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    exports, Buffer, console, process: { env },
    require: (n) => (n === '@/lib/impersonation' ? loadServerAuth('src/lib/impersonation.ts', env) : require(n)),
  });
  return exports;
}

// ทะเบียนฐานข้อมูลตัวจริง (มีฐานหลักฐานเดียว = เหมือนก่อนมีหลายฐาน)
function loadDbRegistry(env) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/db-registry.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports, process: { env }, console, globalThis: {} });
  return exports;
}

function setup(results, configured = true) {
  const calls = [];
  const db = { from(table) {
    const call = { table, filters: [] }; calls.push(call);
    const result = results.shift();
    const query = {
      select(value) { call.select = value; return this; }, order() { return this; },
      eq(...args) { call.filters.push(args); return this; },
      in() { return this; }, limit() { return this; },
      insert(value) { call.insert = value; return this; },
      maybeSingle() { return Promise.resolve(result); },
      single() { return Promise.resolve(result); },
      then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
    };
    return query;
  }};
  const exports = {};
  const env = configured ? { SUPABASE_SERVICE_ROLE_KEY: 'test', NEXT_PUBLIC_SUPABASE_URL: 'https://example.test' } : { NEXT_PUBLIC_SUPABASE_URL: '' };
  const source = fs.readFileSync('src/lib/payment-slips-server.ts', 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    exports, Buffer, process: { env },
    require(name) {
      if (name === '@supabase/supabase-js') return { createClient: () => db };
      if (name === '@/lib/supabase-relational') return { toUuid: id => 'uuid-' + id };
      if (name === '@/lib/branch-ownership') return loadBranchOwnership();
      if (name === '@/lib/impersonation') return loadServerAuth('src/lib/impersonation.ts', env);
      if (name === '@/lib/account-session') return loadServerAuth('src/lib/account-session.ts', env);
      if (name === '@/lib/staff') {
        const ex = {};
        vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/staff.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: ex });
        return ex;
      }
      if (name === '@/lib/db-registry') return loadDbRegistry(env);
      if (name === '@/lib/slip-verification') return { validateImageSignature: () => ({ isValid: true, format: 'png' }) };
      return require(name);
    },
  });
  return { api: exports, calls };
}

// Branch ownership is invoices.property_id (buildings table removed 2026-11-12): one query,
// filtered by invoice number AND branch, because invoice numbers repeat between branches.
const hasFilter = (call, key, value) => call.filters.some(([k, v]) => k === key && v === value);

test('stores original image bytes under the invoice branch and leaves payment pending', async () => {
  const { api, calls } = setup([{ data: [{ id: 'invoice-1' }] }, { data: [] }, { data: { id: 'slip-1' } }]);
  const bytes = Buffer.from([0, 255, 128, 1, 0, 200]);
  assert.equal(await api.savePaymentSlip('branch-a', 'INV-1', bytes), 'slip-1');
  assert.equal(calls[0].table, 'invoices');
  assert.ok(hasFilter(calls[0], 'invoice_number', 'INV-1'));
  assert.ok(hasFilter(calls[0], 'property_id', 'uuid-branch-a'));
  assert.deepEqual(api.decodeSlipImage(calls[2].insert.image_data), bytes);
  assert.equal(calls[2].insert.invoice_id, 'invoice-1');
  assert.equal(calls[2].insert.verification_status, 'pending');
  assert.equal(calls[2].insert.property_id, 'uuid-branch-a');
});

test('refuses images when invoice is absent from the requested branch', async () => {
  // e.g. INV-1 exists only in branch-a: the branch-b query returns nothing → 404, nothing stored
  const { api, calls } = setup([{ data: [] }]);
  await assert.rejects(api.savePaymentSlip('branch-b', 'INV-1', Buffer.from('image')), e => e.status === 404);
  assert.equal(calls.length, 1);
  assert.ok(hasFilter(calls[0], 'property_id', 'uuid-branch-b'));
});

test('invoice lookup failure fails closed without storing the image', async () => {
  const { api, calls } = setup([{ data: null, error: { message: 'down' } }]);
  await assert.rejects(api.savePaymentSlip('branch-a', 'INV-1', Buffer.from('image')), e => e.status === 503);
  assert.equal(calls.length, 1);
});

test('retry reuses an existing slip without inserting another image', async () => {
  const { api, calls } = setup([{ data: [{ id: 'invoice-1' }] }, { data: [{ id: 'existing-slip' }] }]);
  assert.equal(await api.savePaymentSlip('branch-a', 'INV-1', Buffer.from('image')), 'existing-slip');
  assert.equal(calls.length, 2);
});

// กุญแจที่ออกให้บัญชี id (รหัสที่เก็บ = "secret") + แถว user_sessions ของเครื่องนั้น
const issued = {};
const auth = loadServerAuth('src/lib/account-session.ts', { SUPABASE_SERVICE_ROLE_KEY: 'test' });
test.before(async () => {
  for (const id of ['owner-a', 'U0001', 'U0002', 'U0009']) {
    const main = { from: () => ({ upsert: async (row) => { issued[id] = { sid: row.session_id }; return { error: null }; } }) };
    const token = await auth.startSession(main, id, 'secret');
    issued[id].token = token;
  }
});
const sessionRow = (id) => ({ data: { session_id: issued[id].sid } });
const basicAuth = (id, secret) => ({ headers: { authorization: 'Basic ' + Buffer.from(id + ':' + (secret || issued[id].token)).toString('base64') } });

test('the password itself, a logged-out token and another account\'s token are refused', async () => {
  const ask = (init, results) => setup(results).api.authorizeSlipRequest(new Request('https://example.test', init), 'P0003');
  const branch = { data: [{ id: 'P0003', owner_id: 'U0002' }] };
  await ask(basicAuth('U0002'), [ownerRow('U0002', ''), sessionRow('U0002'), branch]);
  await assert.rejects(ask(basicAuth('U0002', 'secret'), [ownerRow('U0002', ''), sessionRow('U0002'), branch]), e => e.status === 401);
  await assert.rejects(ask(basicAuth('U0002'), [ownerRow('U0002', ''), { data: null }, branch]), e => e.status === 401);
  await assert.rejects(ask(basicAuth('U0002', issued.U0001.token), [ownerRow('U0002', ''), sessionRow('U0002'), branch]), e => e.status === 401);
});

test('owner credentials cannot read another owners branch', async () => {
  const { api } = setup([
    { data: { id: 'owner-a', role: 'owner', is_active: true, phone: '0800000001', assigned_branch_ids: ['pwd:secret'] } },
    sessionRow('owner-a'),
    { data: [{ value: [{ id: 'branch-b', ownerId: 'owner-b', ownerPhone: '0800000002' }] }] },
  ]);
  const request = new Request('https://example.test', basicAuth('owner-a'));
  await assert.rejects(api.authorizeSlipRequest(request, 'branch-b'), e => e.status === 403);
});

const ownerRow = (id, phone) => ({ data: { id, role: 'owner', is_active: true, phone, assigned_branch_ids: ['pwd:secret'] } });

test('owner of a branch (owner_id column from the database) is allowed', async () => {
  // แถวจริงจาก Supabase เป็น snake_case — เดิมอ่าน ownerId จึงได้ 403 กับสาขาของตัวเอง
  const { api } = setup([ownerRow('U0002', '0800000002'), sessionRow('U0002'), { data: [{ id: 'P0003', owner_id: 'U0002', phone: '021111111' }] }]);
  const result = await api.authorizeSlipRequest(new Request('https://example.test', basicAuth('U0002')), 'P0003');
  assert.equal(result.propertyUuid, 'uuid-P0003');
});

test('owner_id of another account is refused even when the branch phone matches', async () => {
  const { api } = setup([ownerRow('U0001', '0800000001'), sessionRow('U0001'), { data: [{ id: 'P0003', owner_id: 'U0002', phone: '0800000001' }] }]);
  await assert.rejects(api.authorizeSlipRequest(new Request('https://example.test', basicAuth('U0001')), 'P0003'), e => e.status === 403);
});

test('missing server key and corrupt database image fail closed', () => {
  const { api } = setup([], false);
  assert.throws(() => api.slipDatabase(), e => e.status === 503);
  assert.throws(() => api.decodeSlipImage('\\x0zz'), e => e.status === 422);
});

test('page permission of a staff account is checked on the server', async () => {
  const staffRow = (tags) => ({ data: { id: 'U0009', role: 'manager', is_active: true, phone: '', assigned_branch_ids: ['all', 'owner:U0002', 'pwd:secret', ...tags] } });
  const branch = { data: [{ id: 'P0003', owner_id: 'U0002' }] };
  const owner = { data: { id: 'U0002', phone: '', is_active: true } };
  const ask = (tags, tabs) => setup([staffRow(tags), sessionRow('U0009'), branch, owner]).api.authorizeSlipRequest(new Request('https://example.test', basicAuth('U0009')), 'P0003', tabs);
  await assert.rejects(ask(['page:meter'], ['broadcast']), e => e.status === 403);
  await ask(['page:meter', 'page:broadcast'], ['broadcast']);
  await ask([], ['broadcast']); // บัญชีเดิมที่ยังไม่ได้เลือกหน้า = ทุกหน้า
  await ask(['page:meter'], undefined);
});
