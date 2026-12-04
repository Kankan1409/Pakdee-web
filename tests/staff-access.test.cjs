const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports });
  return exports;
}
const own = load('src/lib/branch-ownership.ts');
const staff = load('src/lib/staff.ts');

const P1 = { id: 'P0001', ownerId: 'U0001' };
const P2 = { id: 'P0002', ownerId: 'U0001' };
const OTHER = { id: 'P0009', ownerId: 'U0002' };
const owner = { id: 'U0001', role: 'owner' };
const staffAll = { id: 'U0005', role: 'manager', ownerId: 'U0001', assignedBranches: ['all'] };
const staffP1 = { id: 'U0006', role: 'manager', ownerId: 'U0001', assignedBranches: ['P0001'] };

test('owner sees own branches only', () => {
  assert.equal(own.userOwnsBranch(P1, owner), true);
  assert.equal(own.userOwnsBranch(OTHER, owner), false);
});

test('staff with "all" sees every branch of their owner, never another owner', () => {
  assert.equal(own.userOwnsBranch(P1, staffAll), true);
  assert.equal(own.userOwnsBranch(P2, staffAll), true);
  assert.equal(own.userOwnsBranch(OTHER, staffAll), false);
});

test('staff with a branch list sees only those branches', () => {
  assert.equal(own.userOwnsBranch(P1, staffP1), true);
  assert.equal(own.userOwnsBranch(P2, staffP1), false);
});

test('staff never gets unclaimed legacy branches in the prune scope', () => {
  const ids = own.accountBranchIds([P1, P2, { id: 'P0003' }], staffP1);
  assert.deepEqual([...ids], ['P0001']);
});

test('new branch created by staff belongs to the owner', () => {
  assert.equal(own.effectiveOwner(staffAll).id, 'U0001');
  assert.equal(own.effectiveOwner(owner).id, 'U0001');
});

test('staff tags round-trip and keep the password', () => {
  const tags = staff.buildStaffTags({ ownerId: 'U0001', password: 'secret1', branches: ['P0001', 'P0001', 'P0002'] });
  const back = staff.parseStaffTags(tags);
  assert.equal(back.password, 'secret1');
  assert.equal(back.ownerId, 'U0001');
  assert.deepEqual([...back.branches], ['P0001', 'P0002']);
  assert.deepEqual([...staff.parseStaffTags(staff.buildStaffTags({ ownerId: 'U1', password: 'x', branches: ['all', 'P0001'] })).branches], ['all']);
});

test('package limits: STARTER none, PRO one per branch, ELITE unlimited', () => {
  const branches = [
    { id: 'P0001', name: 'A', plan: 'starter' },
    { id: 'P0002', name: 'B', plan: 'pro' },
    { id: 'P0003', name: 'C', plan: 'elite' },
  ];
  assert.match(staff.staffQuotaError(branches, [], ['P0001']), /STARTER/);
  assert.equal(staff.staffQuotaError(branches, [], ['P0002']), null);
  assert.match(staff.staffQuotaError(branches, [{ name: 'นานา', branches: ['P0002'] }], ['P0002']), /PRO.*นานา/);
  assert.equal(staff.staffQuotaError(branches, [{ name: 'a', branches: ['P0003'] }, { name: 'b', branches: ['P0003'] }], ['P0003']), null);
  // "ทุกสาขา" ครอบ STARTER ด้วย → ไม่ได้
  assert.match(staff.staffQuotaError(branches, [], ['all']), /STARTER/);
  // คนที่มีอยู่แบบ "ทุกสาขา" กินโควตา PRO ของทุกสาขา
  assert.match(staff.staffQuotaError(branches.slice(1), [{ name: 'x', branches: ['all'] }], ['P0002']), /PRO/);
  // สาขาที่ยังไม่มีแพ็กเกจ = PRO
  assert.equal(staff.staffQuotaError([{ id: 'P9', name: 'D' }], [], ['P9']), null);
});

test('page permissions: tags round-trip, old accounts keep every page', () => {
  const tags = staff.buildStaffTags({ ownerId: 'U0001', password: 'secret1', branches: ['P0001'], pages: ['room-grid', 'meter'], perms: ['bank'] });
  const back = staff.parseStaffTags(tags);
  assert.deepEqual([...back.branches], ['P0001']);
  assert.deepEqual([...back.pages], ['room-grid', 'meter']);
  assert.deepEqual([...back.perms], ['bank']);
  assert.equal(back.password, 'secret1');
  const legacy = staff.parseStaffTags(['all', 'owner:U0001', 'pwd:x']);
  assert.equal(legacy.pages, null);
  assert.deepEqual([...legacy.branches], ['all']);
});

test('page permissions: staff only opens chosen pages; billing is owner-only', () => {
  const allowed = ['room-grid', 'tenants'];
  assert.equal(staff.staffCanOpenTab(allowed, 'room-grid'), true);
  assert.equal(staff.staffCanOpenTab(allowed, 'reports'), false);
  assert.equal(staff.staffCanOpenTab(allowed, 'tenant-new'), true);
  assert.equal(staff.staffCanOpenTab(allowed, 'billing'), false);
  assert.equal(staff.staffCanOpenTab(allowed, 'plan-locked'), true);
  assert.equal(staff.staffCanOpenTab(undefined, 'reports'), true);
});
