const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(now) {
  const exports = {};
  const src = ts.transpileModule(fs.readFileSync('src/lib/billing.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }
  vm.runInNewContext(src, { exports, Date: FakeDate, require: () => ({}), console });
  return exports;
}
const NOW = Date.UTC(2026, 11, 3, 5, 0, 0); // 3 ธ.ค. 2026

test('first purchase starts today: monthly +1 month, yearly +1 year', () => {
  const b = load(NOW);
  assert.equal(b.nextExpiry('monthly', null, 'pro').toISOString().slice(0, 10), '2027-01-03');
  assert.equal(b.nextExpiry('yearly', null, 'pro').toISOString().slice(0, 10), '2027-12-03');
});

test('renewing the same plan before it ends extends from the old end date', () => {
  const b = load(NOW);
  const cur = { plan: 'pro', expires_at: '2026-12-20T00:00:00Z' };
  assert.equal(b.nextExpiry('monthly', cur, 'pro').toISOString().slice(0, 10), '2027-01-20');
});

test('switching plan or renewing after expiry starts from today', () => {
  const b = load(NOW);
  assert.equal(b.nextExpiry('monthly', { plan: 'pro', expires_at: '2026-12-20T00:00:00Z' }, 'elite').toISOString().slice(0, 10), '2027-01-03');
  assert.equal(b.nextExpiry('monthly', { plan: 'pro', expires_at: '2026-11-01T00:00:00Z' }, 'pro').toISOString().slice(0, 10), '2027-01-03');
});

test('slip sent in LINE renews the paid branch that expires soonest', () => {
  const exports = {};
  const src = ts.transpileModule(fs.readFileSync('src/lib/system-line.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(src, { exports, require: () => ({}), console });
  const pick = exports.pickRenewalBranch;
  const b = (id, plan, expiresAt) => ({ id, name: id, plan, expiresAt });
  assert.equal(pick([b('A', 'pro', '2027-02-01'), b('B', 'elite', '2027-01-05'), b('C', 'starter', null)]).id, 'B');
  // ไม่มีวันหมดอายุ (ของเดิม/dev ตั้งให้) หรือ Starter = ไม่ต่ออายุให้
  assert.equal(pick([b('A', 'pro', null), b('C', 'starter', null)]), null);
});

test('lock rules: no row = legacy (open) · expired / unpaid = locked · trial shows until it ends', () => {
  const exports = {};
  const src = ts.transpileModule(fs.readFileSync('src/lib/plan-rules.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(src, { exports, Date });
  const st = exports.branchLockState;
  const now = Date.UTC(2026, 11, 3);
  assert.deepEqual({ ...st(null, now) }, { locked: false, trial: false, expiresAt: null });
  assert.equal(st({ expires_at: null, period: 'manual' }, now).locked, false);
  assert.equal(st({ expires_at: '2026-12-02T00:00:00Z', period: 'monthly' }, now).locked, true);
  assert.equal(st({ expires_at: '2026-12-03T00:00:00Z', period: 'unpaid' }, now).locked, true);
  const t = st({ expires_at: '2027-01-02T00:00:00Z', period: 'trial' }, now);
  assert.equal(t.locked, false);
  assert.equal(t.trial, true);
  assert.equal(st({ expires_at: '2026-12-01T00:00:00Z', period: 'trial' }, now).trial, false);
  assert.equal(exports.TRIAL_DAYS, 30);
});

test('per-account plan: branch limits 1 / 3 / unlimited · account row id · best plan when migrating', () => {
  const exports = {};
  const src = ts.transpileModule(fs.readFileSync('src/lib/plan-rules.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(src, { exports, Date });
  assert.equal(exports.branchLimitOf('starter'), 1);
  assert.equal(exports.branchLimitOf('pro'), 3);
  assert.equal(exports.branchLimitOf('elite'), Infinity);
  assert.equal(exports.accountSubId('U0001'), '*U0001');
  assert.equal(exports.isAccountSubId('*U0001'), true);
  assert.equal(exports.isAccountSubId('P0001'), false);
  assert.equal(exports.bestPlan(['starter', 'pro', 'starter']), 'pro');
  assert.equal(exports.bestPlan(['ELITE', 'pro']), 'elite');
  assert.equal(exports.bestPlan([]), 'starter');
});
