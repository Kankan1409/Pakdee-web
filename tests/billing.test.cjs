const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(now, file = 'src/lib/plan-rules.ts') {
  const exports = {};
  const src = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }
  vm.runInNewContext(src, { exports, Date: FakeDate, require: () => ({}), console });
  return exports;
}
const NOW = Date.UTC(2026, 11, 3, 5, 0, 0); // 3 ธ.ค. 2026

test('first purchase starts today: monthly +1 month, yearly +1 year to month end', () => {
  const b = load(NOW);
  assert.equal(b.nextExpiry('monthly', null, 'pro').toISOString().slice(0, 10), '2027-01-03');
  assert.equal(b.nextExpiry('yearly', null, 'pro').toISOString().slice(0, 10), '2027-12-31');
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

test('yearly ends on the last day of the month, Thai time (22 Jan 2027 -> 31 Jan 2028)', () => {
  const b = load(Date.UTC(2027, 0, 22, 5));
  assert.equal(b.nextExpiry('yearly', null, 'pro').toISOString(), '2028-01-31T16:59:59.000Z');
  // ต่อจากวันหมดเดิมที่ยังไม่ถึง
  const early = load(NOW);
  assert.equal(early.nextExpiry('yearly', { plan: 'pro', period: 'trial', expires_at: '2027-01-22T05:00:00Z' }, 'pro').toISOString(), '2028-01-31T16:59:59.000Z');
  // ต่อรายปีซ้ำ: สิ้นเดือน → สิ้นเดือนปีถัดไป (ก.พ. ปีอธิกสุรทิน = 29)
  assert.equal(early.nextExpiry('yearly', { plan: 'pro', period: 'yearly', expires_at: '2027-02-28T16:59:59Z' }, 'pro').toISOString(), '2028-02-29T16:59:59.000Z');
  // หลังเที่ยงคืนไทยแต่ยังเป็นเดือนก่อนใน UTC
  assert.equal(load(Date.UTC(2027, 0, 31, 18)).nextExpiry('yearly', null, 'pro').toISOString(), '2028-02-29T16:59:59.000Z');
});

test('monthly paid in the 7-day grace continues from the old end · after grace starts today', () => {
  const cur = { plan: 'pro', period: 'monthly', expires_at: '2027-02-22T16:59:59Z' };
  const pay = (d) => load(Date.UTC(2027, 1, d, 5)).nextExpiry('monthly', cur, 'pro').toISOString().slice(0, 10);
  assert.equal(pay(25), '2027-03-22');
  assert.equal(load(Date.UTC(2027, 2, 5, 5)).nextExpiry('monthly', cur, 'pro').toISOString().slice(0, 10), '2027-04-05');
});

test('yearly paid in the 7-day grace continues from the old end · after grace starts today', () => {
  const cur = { plan: 'pro', period: 'yearly', expires_at: '2028-01-31T16:59:59Z' };
  assert.equal(load(Date.UTC(2028, 1, 5)).nextExpiry('yearly', cur, 'pro').toISOString(), '2029-01-31T16:59:59.000Z');
  assert.equal(load(Date.UTC(2028, 1, 10)).nextExpiry('yearly', cur, 'pro').toISOString(), '2029-02-28T16:59:59.000Z');
});

test('monthly and yearly get 7 more days before locking', () => {
  const st = load(NOW).branchLockState;
  const exp = '2028-01-31T16:59:59.000Z';
  const at = (d, h) => Date.UTC(2028, 1, d, h);
  for (const period of ['monthly', 'yearly']) {
  const y = (now) => st({ expires_at: exp, period }, now);
  assert.equal(y(Date.UTC(2028, 0, 31, 12)).graceUntil, null);
  assert.equal(y(at(1, 0)).locked, false);
  assert.equal(y(at(1, 0)).graceUntil, '2028-02-07T16:59:59.000Z');
  assert.equal(y(at(7, 16)).locked, false);
  assert.equal(y(at(7, 17)).locked, true);
  assert.equal(y(at(7, 17)).graceUntil, null);
  }
  for (const period of ['manual', 'trial', 'unpaid']) assert.equal(st({ expires_at: exp, period }, at(1, 0)).locked, true);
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
  assert.deepEqual({ ...st(null, now) }, { locked: false, trial: false, expiresAt: null, graceUntil: null });
  assert.equal(st({ expires_at: null, period: 'manual' }, now).locked, false);
  assert.equal(st({ expires_at: '2026-12-02T00:00:00Z', period: 'monthly' }, now).locked, false);
  assert.equal(st({ expires_at: '2026-11-25T00:00:00Z', period: 'monthly' }, now).locked, true);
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

test('trial countdown: not started, counting, ended, and hidden when not on trial', () => {
  const t = load(NOW).trialInfo;
  const at = (ms) => ({ period: 'trial', expiresAt: new Date(NOW + ms).toISOString() });
  const day = 86_400_000;
  assert.equal(t({ trialReady: true, period: null, expiresAt: null }).state, 'ready');
  assert.equal(t({ trialReady: true }).daysLeft, 30);
  assert.equal(t(at(30 * day)).daysLeft, 30);
  assert.equal(t(at(29.2 * day)).daysLeft, 30);
  assert.equal(t(at(1000)).daysLeft, 1);
  assert.equal(t(at(1000)).state, 'active');
  assert.equal(t(at(0)).state, 'ended');
  for (const a of [null, undefined, { period: 'monthly', expiresAt: at(day).expiresAt }, { period: 'unpaid', expiresAt: at(-day).expiresAt }, { period: null, expiresAt: null, trialReady: false }]) assert.equal(t(a), null);
});

test('new account without a branch is told about the trial only when it can still get one', async () => {
  const run = async ({ props = [], subs = [], subsError = null }) => {
    const table = (rows, error) => {
      const q = { select: () => q, eq: () => q, order: () => q, then: (ok) => ok({ data: error ? null : rows, error }) };
      return q;
    };
    const { loadApp } = require('./load-app.cjs');
    const rules = load(NOW);
    const b = loadApp('src/lib/billing.ts', {
      '@supabase/supabase-js': { createClient: () => ({ from: (n) => (n === 'properties' ? table(props, null) : table(subs, subsError)) }) },
      '@/lib/db-registry': { getDbConfig: () => ({ url: 'x' }), MAIN_DB_KEY: 'main', normalizeDbKey: () => 'main', serviceKeyFor: () => 'k' },
      '@/lib/system-settings': { getSystemSetting: async () => '2026-12-01T00:00:00Z', setSystemSetting: async () => null },
      '@/lib/plan-rules': rules,
    }, NOW);
    return (await b.ownerAccountStatus({ id: 'U0001' })).account.trialReady;
  };
  assert.equal(await run({}), true);
  assert.equal(await run({ subs: [{ period: 'migrated', trial_used: true, property_id: 'P0001', db_key: 'main' }] }), false);
  assert.equal(await run({ subsError: { message: 'down' } }), false);
  assert.equal(await run({ props: [{ id: 'P0001', created_at: '2026-11-01T00:00:00Z' }] }), false);
});
