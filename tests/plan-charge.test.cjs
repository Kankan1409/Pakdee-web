const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { loadApp } = require('./load-app.cjs');

const NOW = '2026-12-24T07:00:00.000Z';
const KEY = Buffer.from('secret-key').toString('base64');
const LIVE = { BEAM_MODE: 'live', BEAM_MERCHANT_ID: 'm1', BEAM_API_KEY: 'k', BEAM_WEBHOOK_KEY: KEY };
const MOCK = { BEAM_MODE: 'mock', BEAM_TEST_ACCOUNTS: 'U0001', NODE_ENV: 'development' };
const PRICES = { starter: { monthly: 199, yearly: 1990 }, pro: { monthly: 499.5, yearly: 4990 }, elite: { monthly: 0, yearly: 0 } };

/** ฐานจำลอง: ตารางเป็น array + คีย์ UNIQUE เหมือนของจริง */
function fakeDb(tables) {
  const unique = { plan_payments: ['trans_ref'], plan_charges: ['id', 'charge_id'] };
  const fail = {};
  const from = (name) => {
    const rows = (tables[name] ||= []);
    const filters = [];
    let op = 'select', payload, single = false, max = Infinity;
    const q = {
      select: () => q, order: () => q,
      insert: (v) => { op = 'insert'; payload = v; return q; },
      update: (v) => { op = 'update'; payload = v; return q; },
      upsert: (v) => { op = 'upsert'; payload = v; return q; },
      eq: (k, v) => { filters.push((r) => r[k] === v); return q; },
      neq: (k, v) => { filters.push((r) => r[k] !== v); return q; },
      in: (k, v) => { filters.push((r) => v.includes(r[k])); return q; },
      gte: (k, v) => { filters.push((r) => String(r[k]) >= String(v)); return q; },
      limit: (n) => { max = n; return q; },
      maybeSingle: () => { single = true; return q; },
      then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
    };
    const run = () => {
      const f = fail[`${name}.${op}`];
      if (f && f.times-- > 0) return { data: null, error: { message: f.message || 'db down' } };
      const hit = rows.filter((r) => filters.every((fn) => fn(r))).slice(0, max);
      if (op === 'insert') {
        for (const k of unique[name] || []) if (payload[k] && rows.some((r) => r[k] === payload[k])) return { data: null, error: { message: `duplicate key value violates unique constraint (${k})` } };
        rows.push({ created_at: NOW, ...payload });
        return { data: null, error: null };
      }
      if (op === 'update') { hit.forEach((r) => Object.assign(r, payload)); return { data: null, error: null }; }
      if (op === 'upsert') {
        const old = rows.find((r) => r.db_key === payload.db_key && r.property_id === payload.property_id);
        if (old) Object.assign(old, payload); else rows.push({ ...payload });
        return { data: null, error: null };
      }
      return { data: single ? (hit[0] ? { ...hit[0] } : null) : hit.map((r) => ({ ...r })), error: null };
    };
    return q;
  };
  return { from, fail };
}

function setup({ env = LIVE, now = NOW, tables = {}, beam = {} } = {}) {
  delete globalThis.__pakdeeBeamAsked;
  const db = fakeDb(tables);
  const calls = [];
  const state = { charge: null, ...beam };
  const mocks = {
    '@supabase/supabase-js': { createClient: () => db },
    '@/lib/db-registry': { getDbConfig: () => ({ url: 'x' }), MAIN_DB_KEY: 'main', normalizeDbKey: (k) => k || 'main', serviceKeyFor: () => 'k' },
    '@/lib/system-settings': { getSystemSetting: async (k) => (k === 'billing_config' ? JSON.stringify({ promptpayNumber: '0800000000', prices: PRICES }) : ''), setSystemSetting: async () => null },
  };
  // เรียก Beam จริงผ่าน fetch — ดักตรงนี้
  if (env.BEAM_MODE !== 'mock') {
    const real = loadApp('src/lib/beam.ts', {}, now, env);
    mocks['@/lib/beam'] = {
      ...real,
      createQrCharge: async (_c, a) => { calls.push(a); if (state.down) throw new Error('down'); state.ref = a.referenceId; return { chargeId: `ch_${calls.length}`, qr: 'data:image/png;base64,AA', rawData: state.rawData || '', expiresAt: a.expiresAt }; },
      getCharge: async () => { if (state.getDown) throw new Error('down'); return state.charge; },
    };
  }
  return { api: loadApp('src/lib/plan-charge.ts', mocks, now, env), db, tables, calls, state };
}
const owner = { id: 'U0001', data_db: null };
const paidFor = (row, over = {}) => ({ chargeId: row.charge_id, referenceId: row.id, merchantId: 'm1', status: 'SUCCEEDED', currency: 'THB', amount: Math.round(row.amount * 100), ...over });
const create = (s, over = {}) => s.api.createPlanCharge({ owner, branchCount: 1, plan: 'pro', period: 'monthly', ...over });

test('webhook signature: matches the example in Beam docs, rejects changed body / wrong key / missing', () => {
  const b = loadApp('src/lib/beam.ts', {}, NOW, LIVE);
  const body = '{"chargeId":"ch_30GtUweMWec7r2hHIsV5xxQeJKp","merchantId":"m_2sHxsByPwESKYM4nMwdEBdhubPS","referenceId":"order#10001","status":"SUCCEEDED","currency":"THB","amount":3000000,"source":"PAYMENT_LINK","sourceId":"57Iot6c11o","transactionTime":"2025-07-23T10:16:12Z","paymentMethod":{"paymentMethodType":"CARD","card":{"last4":"1111","brand":"VISA"},"cardInstallments":null,"cardNetworkToken":null,"qrPromptPay":null,"alipay":null,"weChatPay":null,"trueMoney":null,"linePay":null,"shopeePay":null,"bangkokBankApp":null,"kPlus":null,"scbEasy":null,"krungsriApp":null},"failureCode":"","customer":{"primaryPhone":{"countryCode":"+66","number":"0958051075"},"email":"","deliveryAddress":{"contactName":"","phone":{"countryCode":"","number":""},"address":{"streetAddress":"","city":"","country":"","postCode":""}}},"createdAt":"2025-07-23T10:15:56.102401Z","updatedAt":"2025-07-23T10:16:17.418991Z"}';
  const key = 'KOFELguf5L1ltuDlkDHGUkPPnQhrgYYijTR4Fqh7APc=';
  const sig = '1XzWtJHZ9Y1tmjkA/XZUIn1ZHrUQp1d0Ms0oDQfJBto=';
  assert.equal(b.validBeamSignature(body, sig, key), true);
  assert.equal(b.validBeamSignature(body.replace('3000000', '3000001'), sig, key), false);
  assert.equal(b.validBeamSignature(body, sig, KEY), false);
  for (const s of [null, '', 'x']) assert.equal(b.validBeamSignature(body, s, key), false);
  assert.equal(b.validBeamSignature(body, sig, ''), false);
});

test('modes: test QR only for listed accounts, mock never in production, live needs every key', () => {
  const forAcc = (env, id) => loadApp('src/lib/beam.ts', {}, NOW, env).beamForAccount(id)?.mode ?? null;
  assert.equal(forAcc({}, 'U0001'), null);
  assert.equal(forAcc(MOCK, 'U0001'), 'mock');
  assert.equal(forAcc(MOCK, 'U0002'), null);
  assert.equal(forAcc({ ...MOCK, BEAM_TEST_ACCOUNTS: '' }, 'U0001'), null);
  assert.equal(forAcc({ ...MOCK, NODE_ENV: 'production' }, 'U0001'), null);
  assert.equal(forAcc({ ...LIVE, BEAM_MODE: 'playground', BEAM_TEST_ACCOUNTS: 'U0001' }, 'U0002'), null);
  assert.equal(forAcc(LIVE, 'U0002'), 'live');
  for (const k of ['BEAM_MERCHANT_ID', 'BEAM_API_KEY', 'BEAM_WEBHOOK_KEY']) assert.equal(forAcc({ ...LIVE, [k]: '' }, 'U0002'), null);
});

test('request sent to Beam: satang, PromptPay QR with expiry, idempotency key, server-side auth', async () => {
  const src = require('node:fs').readFileSync('src/lib/beam.ts', 'utf8');
  const ts = require('typescript');
  const module = { exports: {} };
  let seen;
  require('node:vm').runInNewContext(ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    module, exports: module.exports, require, Buffer, AbortSignal, process: { env: { ...LIVE, BEAM_MODE: 'playground' } },
    fetch: async (url, init) => { seen = { url, ...init, body: JSON.parse(init.body) }; return { ok: true, json: async () => ({ chargeId: 'ch_1', actionRequired: 'ENCODED_IMAGE', encodedImage: { expiry: 'E', imageBase64Encoded: 'AA==', rawData: 'raw' } }) }; },
  });
  const b = module.exports;
  const r = await b.createQrCharge(b.beamConfig(), { referenceId: 'PK1', satang: 49950, expiresAt: 'X' });
  assert.equal(seen.url, 'https://playground.api.beamcheckout.com/api/v1/charges');
  assert.equal(seen.headers.Authorization, `Basic ${Buffer.from('m1:k').toString('base64')}`);
  assert.equal(seen.headers['x-beam-idempotency-key'], 'PK1');
  assert.deepEqual(seen.body, { amount: 49950, currency: 'THB', paymentMethod: { paymentMethodType: 'QR_PROMPT_PAY', qrPromptPay: { expiryTime: 'X' } }, referenceId: 'PK1' });
  assert.equal(r.qr, 'data:image/png;base64,AA==');
});

test('paid QR opens the plan once, even when Beam sends the same event again', async () => {
  const s = setup({ tables: { plan_subscriptions: [{ db_key: 'main', property_id: '*U0001', plan: 'pro', period: 'monthly', expires_at: '2027-01-10T00:00:00.000Z' }] } });
  const c = await create(s);
  assert.equal(c.ok, true);
  assert.equal(s.calls[0].satang, 49950);
  const row = s.tables.plan_charges[0];
  assert.equal((await s.api.planChargeState('U0001', c.id)).state, 'pending');
  assert.equal(await s.api.handleBeamCharge(paidFor(row)), null);
  assert.equal(await s.api.handleBeamCharge(paidFor(row)), null);
  assert.equal(s.tables.plan_payments.length, 1);
  // ต่อจากวันหมดเดิม 1 เดือน ครั้งเดียว
  assert.equal(s.tables.plan_subscriptions[0].expires_at, '2027-02-10T00:00:00.000Z');
  const st = await s.api.planChargeState('U0001', c.id);
  assert.equal(st.state, 'paid');
  assert.equal(st.paidUntil, '2027-02-10T00:00:00.000Z');
});

test('two notifications at the same moment still add one month only', async () => {
  const s = setup();
  await create(s);
  const row = s.tables.plan_charges[0];
  await Promise.all([s.api.handleBeamCharge(paidFor(row)), s.api.handleBeamCharge(paidFor(row))]);
  assert.equal(s.tables.plan_payments.length, 1);
  assert.equal(s.tables.plan_subscriptions[0].expires_at.slice(0, 10), '2027-01-24');
});

test('money received but opening the plan failed: Beam is told to resend, retry does not add extra days', async () => {
  const s = setup();
  const c = await create(s);
  const row = s.tables.plan_charges[0];
  s.db.fail['plan_subscriptions.upsert'] = { times: 1 };
  assert.ok(await s.api.handleBeamCharge(paidFor(row)));
  assert.equal(row.status, 'received');
  assert.equal(s.tables.plan_payments.length, 1);
  // หน้าเว็บถามรอบถัดไป = ลองเปิดใหม่เอง
  assert.equal((await s.api.planChargeState('U0001', c.id)).state, 'paid');
  assert.equal(s.tables.plan_payments.length, 1);
  assert.equal(s.tables.plan_subscriptions[0].expires_at.slice(0, 10), '2027-01-24');
});

test('wrong amount / currency / merchant / charge / mode never opens the plan', async () => {
  for (const over of [{ amount: 100 }, { currency: 'USD' }, { merchantId: 'other' }, { chargeId: 'ch_other' }]) {
    const s = setup();
    await create(s);
    await s.api.handleBeamCharge(paidFor(s.tables.plan_charges[0], over));
    assert.equal(s.tables.plan_charges[0].status, 'pending');
    assert.equal((s.tables.plan_payments || []).length, 0);
  }
  const s = setup();
  await create(s);
  s.tables.plan_charges[0].mode = 'playground';
  assert.equal(await s.api.handleBeamCharge(paidFor(s.tables.plan_charges[0])), null);
  assert.equal(s.tables.plan_charges[0].status, 'pending');
  // รายการที่ไม่ใช่ของเรา
  assert.equal(await s.api.handleBeamCharge({ referenceId: 'order#1', status: 'SUCCEEDED' }), null);
});

test('no webhook: the page asks Beam itself · another account cannot see the charge', async () => {
  const s = setup();
  const c = await create(s);
  s.state.charge = paidFor(s.tables.plan_charges[0]);
  assert.equal(await s.api.planChargeState('U0002', c.id), null);
  assert.equal((await s.api.planChargeState('U0001', c.id)).state, 'paid');
});

test('reopening the plan page finds a payment whose notification was lost', async () => {
  const s = setup();
  await create(s);
  s.state.charge = paidFor(s.tables.plan_charges[0]);
  await s.api.recheckOpenCharges('U0001');
  assert.equal(s.tables.plan_charges[0].status, 'paid');
});

test('expired only after Beam confirms unpaid · late payment still counts · Beam down = keep waiting', async () => {
  const tables = {};
  const s = setup({ tables });
  const c = await create(s);
  const later = setup({ tables, now: '2026-12-24T07:11:00.000Z', beam: { charge: { ...paidFor(tables.plan_charges[0]), status: 'PENDING' } } });
  assert.equal((await later.api.planChargeState('U0001', c.id)).state, 'expired');
  const down = setup({ tables, now: '2026-12-24T07:11:00.000Z', beam: { getDown: true } });
  assert.equal((await down.api.planChargeState('U0001', c.id)).state, 'pending');
  await later.api.handleBeamCharge(paidFor(tables.plan_charges[0]));
  assert.equal(tables.plan_charges[0].status, 'paid');
});

test('failed payment is shown as failed', async () => {
  const s = setup();
  const c = await create(s);
  await s.api.handleBeamCharge(paidFor(s.tables.plan_charges[0], { status: 'FAILED', failureCode: 'CH_INSUFFICIENT_FUNDS' }));
  assert.equal((await s.api.planChargeState('U0001', c.id)).state, 'failed');
});

test('creating a QR: refuses no price, too many branches, too many QRs, Beam down', async () => {
  const s = setup();
  assert.match((await create(s, { plan: 'elite' })).error, /ราคา/);
  assert.match((await create(s, { plan: 'starter', branchCount: 2 })).error, /สาขา/);
  assert.equal(s.calls.length, 0);
  for (let i = 0; i < 10; i++) assert.equal((await create(s)).ok, true);
  assert.equal((await create(s)).status, 429);
  const down = setup({ beam: { down: true } });
  assert.equal((await create(down)).status, 502);
  assert.equal(down.tables.plan_charges[0].status, 'failed');
});

test('mock mode: works without Beam, only for the test account', async () => {
  const s = setup({ env: MOCK });
  const c = await create(s);
  assert.equal(c.ok, true);
  assert.ok(await s.api.simulatePaid('U0002', c.id));
  assert.equal(await s.api.simulatePaid('U0001', c.id), null);
  assert.equal((await s.api.planChargeState('U0001', c.id)).state, 'paid');
  assert.match(s.tables.plan_payments[0].paid_by, /ทดสอบ/);
  // โหมดเงินจริงกดจำลองไม่ได้
  const live = setup();
  const l = await create(live);
  assert.ok(await live.api.simulatePaid('U0001', l.id));
  assert.equal(live.tables.plan_charges[0].status, 'pending');
});

test('webhook route: 503 not set up · 401 bad signature · 200 ok · 500 so Beam resends', async () => {
  const sign = (b) => createHmac('sha256', Buffer.from(KEY, 'base64')).update(b).digest('base64');
  const run = async (env, result, { event = 'charge.succeeded', body = '{"a":1}', sig } = {}) => {
    const seen = [];
    const mocks = { '@/lib/plan-charge': { handleBeamCharge: async (c) => { seen.push(c); return result; } } };
    const vm = require('node:vm');
    const ts = require('typescript');
    const module = { exports: {} };
    vm.runInNewContext(ts.transpileModule(require('node:fs').readFileSync('src/app/api/beam/webhook/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
      module, exports: module.exports, Response, require: (n) => mocks[n] || loadApp('src/lib/beam.ts', {}, NOW, env),
    });
    const res = await module.exports.POST(new Request('http://x', { method: 'POST', body, headers: { 'x-beam-signature': sig ?? sign(body), 'x-beam-event': event } }));
    return [res.status, seen.length];
  };
  assert.deepEqual(await run({}, null), [503, 0]);
  assert.deepEqual(await run(LIVE, null, { sig: 'AAAA' }), [401, 0]);
  assert.deepEqual(await run(LIVE, null), [200, 1]);
  assert.deepEqual(await run(LIVE, null, { event: 'refund.succeeded' }), [200, 0]);
  assert.deepEqual(await run(LIVE, 'db down'), [500, 1]);
});
