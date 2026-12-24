const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app.cjs');
const { fakeDb } = require('./fake-db.cjs');

const NOW = '2026-12-24T07:00:00.000Z';
const ENV = { SUPABASE_SERVICE_ROLE_KEY: 'service-key' };
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(2000)]);
const PRICES = { starter: { monthly: 199, yearly: 1990 }, pro: { monthly: 499, yearly: 4990 }, elite: { monthly: 0, yearly: 0 } };

/** โหลดโค้ดจริงทั้งเส้น (ลิงก์ → ตรวจสลิป → เปิดแพ็กเกจ) จำลองแค่ฐานข้อมูลกับ Slip2Go */
function setup({ now = NOW, tables, env = ENV } = {}) {
  delete globalThis.__pakdeeSlipBusy;
  tables ||= { user_profiles: [{ id: 'U0001', role: 'owner', is_active: true, data_db: 'main' }], properties: [{ id: 'P0001', owner_id: 'U0001', plan: 'starter' }] };
  const db = fakeDb(tables);
  const slip = { calls: 0, next: null, result: { success: true, amount: 499, transRef: 'T1', senderBank: 'KBANK' } };
  const lib = loadApp('src/lib/slip-link.ts', {
    '@supabase/supabase-js': { createClient: () => db },
    '@/lib/db-registry': { getDbConfig: () => ({ url: 'x' }), MAIN_DB_KEY: 'main', normalizeDbKey: (k) => k || 'main', serviceKeyFor: () => 'k', isReleasedDb: (k) => k === 'released' },
    '@/lib/system-settings': { getSystemSetting: async (k) => (k === 'billing_config' ? JSON.stringify({ promptpayNumber: '0800000000', prices: PRICES }) : ''), setSystemSetting: async () => null, resolveSlip2goKey: async () => ({ key: 'k' }) },
    './slip2go': {},
    '@/lib/slip2go': { verifyWithSlip2Go: async () => { slip.calls++; if (slip.wait) await slip.wait; return slip.result; } },
  }, now, env);
  const state = (id) => lib.slipLinkState(db, 'U0001', id);
  return { lib, db, tables, slip, state };
}

test('slip sent from the phone opens the plan and the computer sees it', async () => {
  const { lib, tables, state } = setup();
  const link = lib.createSlipLink('U0001', 'pro', 'monthly');
  assert.equal((await state(link.id)).state, 'waiting');
  const seen = await lib.viewSlipLink(link.token);
  assert.equal(seen.amount, 499);
  assert.equal(JSON.stringify(seen).includes('U0001'), false);
  const r = await lib.paySlipLink(link.token, PNG);
  assert.equal(r.state, 'paid');
  assert.equal(tables.plan_subscriptions[0].plan, 'pro');
  assert.equal(tables.properties[0].plan, 'pro');
  const pc = await state(link.id);
  assert.equal(pc.state, 'paid');
  assert.equal(pc.paidUntil, tables.plan_payments[0].expires_at);
});

test('a paid link cannot be paid again, but still shows the result', async () => {
  const { lib, tables, slip } = setup();
  const link = lib.createSlipLink('U0001', 'pro', 'monthly');
  await lib.paySlipLink(link.token, PNG);
  slip.result = { ...slip.result, transRef: 'T2' };
  assert.equal((await lib.paySlipLink(link.token, PNG)).state, 'paid');
  assert.equal(slip.calls, 1);
  assert.equal(tables.plan_payments.length, 1);
  const later = setup({ now: '2026-12-24T09:00:00.000Z', tables });
  assert.equal((await later.lib.viewSlipLink(link.token)).state, 'paid');
});

test('rejected slip: reason shown on both screens, then a good slip works', async () => {
  const { lib, slip, state } = setup();
  const link = lib.createSlipLink('U0001', 'pro', 'monthly');
  const good = slip.result;
  slip.result = { success: false, error: 'สลิปปลอม' };
  assert.equal((await lib.paySlipLink(link.token, PNG)).error, 'สลิปปลอม');
  const pc = await state(link.id);
  assert.equal(pc.state, 'waiting');
  assert.equal(pc.error, 'สลิปปลอม');
  slip.result = good;
  assert.equal((await lib.paySlipLink(link.token, PNG)).state, 'paid');
});

test('changed, unsigned, or expired links are refused without checking a slip', async () => {
  const { lib, slip, tables } = setup();
  const link = lib.createSlipLink('U0001', 'starter', 'monthly');
  const [payload, mac] = link.token.split('.');
  const forged = Buffer.from(Buffer.from(payload, 'base64url').toString().replace('starter', 'pro')).toString('base64url');
  for (const t of ['', 'x', payload, `${forged}.${mac}`, `${payload}.${mac}.x`, `${payload}.`, undefined]) assert.equal((await lib.paySlipLink(t, PNG)).status, 404);
  assert.equal(setup({ env: { SUPABASE_SERVICE_ROLE_KEY: 'other' } }).lib.readSlipLink(link.token), null);
  assert.equal(setup({ env: {} }).lib.createSlipLink('U0001', 'pro', 'monthly'), null);
  const late = setup({ now: '2026-12-24T07:31:00.000Z', tables });
  assert.equal((await late.lib.paySlipLink(link.token, PNG)).status, 410);
  assert.equal(slip.calls + late.slip.calls, 0);
});

test('closed, staff, or moved accounts cannot use a link', async () => {
  for (const change of [{ is_active: false }, { role: 'manager' }, { data_db: 'released' }]) {
    const { lib, tables, slip } = setup();
    const link = lib.createSlipLink('U0001', 'pro', 'monthly');
    Object.assign(tables.user_profiles[0], change);
    assert.equal((await lib.paySlipLink(link.token, PNG)).status, 404);
    assert.equal(slip.calls, 0);
  }
});

test('stops after too many rejected slips · double tap is checked once', async () => {
  const a = setup();
  const link = a.lib.createSlipLink('U0001', 'pro', 'monthly');
  a.slip.result = { success: false, error: 'x' };
  for (let i = 0; i < a.lib.MAX_FAILED; i++) await a.lib.paySlipLink(link.token, PNG);
  assert.equal((await a.lib.paySlipLink(link.token, PNG)).status, 429);
  assert.equal(a.slip.calls, a.lib.MAX_FAILED);

  const b = setup();
  const l2 = b.lib.createSlipLink('U0001', 'pro', 'monthly');
  let release;
  b.slip.wait = new Promise((r) => { release = r; });
  const first = b.lib.paySlipLink(l2.token, PNG);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await b.state(l2.id)).state, 'checking');
  assert.equal((await b.lib.paySlipLink(l2.token, PNG)).status, 409);
  release();
  assert.equal((await first).state, 'paid');
  assert.equal(b.slip.calls, 1);
});

test('money taken but plan not opened is never shown as success', async () => {
  const { lib, db, tables, state } = setup();
  const link = lib.createSlipLink('U0001', 'pro', 'monthly');
  db.fail['plan_subscriptions.upsert'] = { times: 1 };
  assert.match((await lib.paySlipLink(link.token, PNG)).error, /อัปเกรดไม่สำเร็จ/);
  assert.equal((await state(link.id)).state, 'checking');
  const later = setup({ now: '2026-12-24T07:01:00.000Z', tables });
  assert.equal((await later.state(link.id)).state, 'stuck');
  assert.equal((await later.lib.paySlipLink(link.token, PNG)).state, 'stuck');
  assert.equal(later.slip.calls, 0);
});

test('another account cannot read the result of a link', async () => {
  const { lib, db } = setup();
  const link = lib.createSlipLink('U0001', 'pro', 'monthly');
  await lib.paySlipLink(link.token, PNG);
  assert.equal((await lib.slipLinkState(db, 'U0002', link.id)).state, 'waiting');
  assert.equal(await lib.slipLinkState(db, 'U0001', 'x'), null);
});
