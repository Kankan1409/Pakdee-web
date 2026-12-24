const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app.cjs');

const NOW = '2026-12-24T03:00:00.000Z';
const pwd = loadApp('src/lib/password.ts', {}, NOW);

/** ตาราง user_profiles จำลอง */
function setup(rows, dbs = ['main']) {
  const table = {
    select: async () => ({ data: rows, error: null }),
    update: (patch) => ({ eq: async (_, id) => { Object.assign(rows.find((r) => r.id === id), patch); return { error: null }; } }),
    insert: async (row) => { rows.push(row); return { error: null }; },
    upsert: async () => ({ error: null }),
  };
  return loadApp('src/lib/accounts-server.ts', {
    '@supabase/supabase-js': { createClient: () => ({ from: () => table }) },
    '@/lib/db-registry': {
      MAIN_DB_KEY: 'main', getDbConfig: () => ({ url: 'https://example.test' }), serviceKeyFor: () => 'k',
      isReleasedDb: (v) => String(v || '').startsWith('released:'), listDatabases: () => dbs.map((key) => ({ key })),
    },
  }, NOW, { SUPABASE_SERVICE_ROLE_KEY: 'k' });
}
const owner = (extra = {}) => ({ id: 'U0001', full_name: 'เจ้าของ', phone: '081-111-1111', email: 'a@b.co', role: 'owner', is_active: true, data_db: null, assigned_branch_ids: ['all', 'pwd:secret1'], ...extra });
const staff = (extra = {}) => ({ id: 'U0002', full_name: 'ผู้ดูแล', phone: '0822222222', email: '', role: 'manager', is_active: true, assigned_branch_ids: ['P0001', 'page:meter', 'owner:U0001', 'pwd:secret2'], ...extra });

test('hash is salted, checks the right password only, and is not itself a password', () => {
  const h = pwd.hashPassword('secret1');
  assert.ok(pwd.isHashedPassword(h) && !h.includes('secret1'));
  assert.notEqual(h, pwd.hashPassword('secret1'));
  assert.equal(pwd.passwordMatches(h, 'secret1'), true);
  assert.equal(pwd.passwordMatches(h, 'secret1'), true); // จากหน่วยความจำ
  assert.equal(pwd.passwordMatches(h, 'secret2'), false);
  assert.equal(pwd.passwordMatches(h, h), false);
  assert.equal(pwd.passwordMatches('', ''), false);
});

test('login upgrades an old plain password once and never returns any password', async () => {
  const rows = [owner(), staff()];
  const api = setup(rows);
  const r = await api.loginAccount('0811111111', 'secret1');
  assert.equal(r.status, 200);
  assert.doesNotMatch(JSON.stringify(r), /pwd:|secret|scrypt/);
  const saved = rows[0].assigned_branch_ids.find((t) => t.startsWith('pwd:')).slice(4);
  assert.ok(pwd.isHashedPassword(saved));
  assert.equal(rows[0].assigned_branch_ids.length, 2);
  assert.equal((await api.loginAccount('A@b.co', 'secret1')).status, 200);
  assert.equal(rows[0].assigned_branch_ids[1], `pwd:${saved}`); // ไม่เข้ารหัสซ้ำ
  assert.ok(rows[1].assigned_branch_ids.includes('pwd:secret2')); // ไม่แตะบัญชีอื่น
});

test('wrong password, closed account and closed owner are refused without changes', async () => {
  const rows = [owner(), staff()];
  assert.equal((await setup(rows).loginAccount('0811111111', 'nope')).status, 401);
  assert.ok(rows[0].assigned_branch_ids.includes('pwd:secret1'));
  assert.equal((await setup([owner({ is_active: false })]).loginAccount('0811111111', 'secret1')).status, 403);
  assert.equal((await setup([owner({ is_active: false }), staff()]).loginAccount('0822222222', 'secret2')).status, 403);
});

test('staff session keeps its branches, pages and owner', async () => {
  const { session } = await setup([owner(), staff()]).loginAccount('0822222222', 'secret2');
  assert.equal(session.role, 'manager');
  assert.equal(session.ownerId, 'U0001');
  assert.deepEqual([...session.assignedBranches], ['P0001']);
  assert.deepEqual([...session.allowedTabs], ['meter']);
});

test('register stores a hash, takes the next id and a free database, and refuses duplicates', async () => {
  const rows = [owner()];
  const api = setup(rows, ['main', 'db2']);
  const form = { fullName: 'ใหม่', phone: '0833333333', password: 'secret3', role: 'manager' };
  const r = await api.registerAccount(form);
  assert.equal(r.session.id, 'U0002');
  assert.equal(r.session.role, 'owner');
  assert.equal(r.session.dataDb, 'db2');
  assert.doesNotMatch(JSON.stringify(r) + JSON.stringify(rows[1]), /secret3/);
  assert.equal((await api.registerAccount(form)).status, 409);
  assert.equal((await api.registerAccount({ ...form, phone: '0844444444' })).status, 409); // ฐานเต็ม
  assert.equal((await api.loginAccount('0833333333', 'secret3')).status, 200);
});
