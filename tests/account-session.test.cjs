// เบราว์เซอร์เก็บกุญแจชั่วคราวแทนรหัสผ่าน: กุญแจต้องไม่มีรหัส และถูกยกเลิกได้
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp } = require('./load-app.cjs');

const HOUR = 3600_000;
const START = Date.parse('2026-12-24T03:00:00Z');

/** เซิร์ฟเวอร์จำลอง: บัญชี + user_sessions ในหน่วยความจำ · at = ชั่วโมงหลังเริ่ม */
function server(state, at = 0) {
  const table = (name) => {
    const f = []; let del = false;
    const rows = state[name];
    const hit = () => rows.filter((r) => f.every(([k, v]) => r[k] === v));
    const q = {
      select: () => q, delete: () => { del = true; return q; }, eq: (k, v) => { f.push([k, v]); return q; },
      update: (patch) => ({ eq: async (k, v) => { rows.filter((r) => r[k] === v).forEach((r) => Object.assign(r, patch)); return { error: null }; } }),
      upsert: async (row) => { state[name] = [...rows.filter((r) => r.user_id !== row.user_id), row]; return { error: null }; },
      maybeSingle: async () => ({ data: hit()[0] || null, error: null }),
      then: (ok, no) => { if (del) { const gone = hit(); state[name] = rows.filter((r) => !gone.includes(r)); } return Promise.resolve({ data: hit(), error: null }).then(ok, no); },
    };
    return q;
  };
  const db = { from: table };
  const mocks = {
    '@supabase/supabase-js': { createClient: () => db },
    '@/lib/billing': { service: () => db },
    '@/lib/db-registry': { MAIN_DB_KEY: 'main', getDbConfig: () => ({ url: 'x' }), serviceKeyFor: () => 'k', isReleasedDb: () => false, listDatabases: () => [{ key: 'main' }] },
    'next/server': { NextResponse: { json: (body, init) => ({ body, status: init.status }) } },
  };
  const now = new Date(START + at * HOUR).toISOString();
  const env = { SUPABASE_SERVICE_ROLE_KEY: 'server-key' };
  const route = loadApp('src/app/api/session/route.ts', mocks, now, env);
  return {
    login: (pass = 'secret1', phone = '0811111111') => loadApp('src/lib/accounts-server.ts', mocks, now, env).loginAccount(phone, pass, 'test'),
    call: (action, token, body = {}, id = 'U0001') => route.POST({
      headers: { get: (h) => (h === 'authorization' ? 'Basic ' + Buffer.from(`${id}:${token}`).toString('base64') : null) },
      json: async () => ({ action, ...body }),
    }),
  };
}
const accounts = () => ({
  user_profiles: [{ id: 'U0001', full_name: 'เจ้าของ', phone: '0811111111', email: '', role: 'owner', is_active: true, assigned_branch_ids: ['all', 'pwd:secret1'] }],
  user_sessions: [],
});

test('login gives a token without the password, and the token works after a refresh', async () => {
  const s = server(accounts());
  const { token } = await s.login();
  assert.match(token, /^ses:/);
  assert.doesNotMatch(Buffer.from(token.slice(4).split('.')[0], 'base64url').toString() + token, /secret1|scrypt/);
  const r = await s.call('restore', token);
  assert.equal(r.body.session.id, 'U0001');
  assert.doesNotMatch(JSON.stringify(r.body), /secret1|scrypt|pwd:/);
});

test('raw password, forged token and a token for another account are refused', async () => {
  const state = accounts();
  state.user_profiles.push({ ...state.user_profiles[0], id: 'U0002', phone: '0822222222' });
  const s = server(state);
  const { token } = await s.login();
  for (const bad of ['secret1', '', 'ses:', token.slice(0, -2) + 'xx']) assert.equal((await s.call('check', bad)).status, 401, bad);
  const payload = Buffer.from(JSON.stringify({ u: 'U0002', s: 'x', p: 'x', e: START + HOUR * 99 })).toString('base64url');
  assert.equal((await s.call('check', `ses:${payload}.${token.split('.')[1]}`, {}, 'U0002')).status, 401);
  assert.equal((await s.call('check', token, {}, 'U0002')).status, 401);
});

test('logging out, another device, a new password and closing the account end the token', async () => {
  const state = accounts();
  const s = server(state);
  const first = (await s.login()).token;
  const second = (await s.login()).token;
  assert.equal((await s.call('check', first)).body.active, false);
  assert.equal((await s.call('check', second)).body.active, true);
  // เครื่องเก่าออกจากระบบ ต้องไม่เตะเครื่องใหม่
  await s.call('logout', first);
  assert.equal((await s.call('check', second)).body.active, true);
  await s.call('logout', second);
  assert.equal((await s.call('check', second)).body.active, false);

  const third = (await s.login()).token;
  const { hashPassword } = loadApp('src/lib/password.ts', {}, new Date(START).toISOString());
  state.user_profiles[0].assigned_branch_ids = ['all', `pwd:${hashPassword('newpass')}`];
  assert.equal((await s.call('check', third)).status, 401);
  const fourth = (await s.login('newpass')).token;
  state.user_profiles[0].is_active = false;
  assert.equal((await s.call('check', fourth)).status, 401);
});

test('token expires after 12 hours, and is renewed while in use', async () => {
  const state = accounts();
  const { token } = await server(state).login();
  assert.equal((await server(state, 1).call('check', token)).body.token, undefined);
  const renewed = (await server(state, 7).call('check', token)).body.token;
  assert.match(renewed, /^ses:/);
  assert.equal((await server(state, 13).call('check', token)).status, 401);
  assert.equal((await server(state, 13).call('check', renewed)).body.active, true);
});

test('password confirmation is checked on the server', async () => {
  const s = server(accounts());
  const { token } = await s.login();
  assert.equal((await s.call('verify', token, { password: 'secret1' })).body.valid, true);
  assert.equal((await s.call('verify', token, { password: 'nope' })).body.valid, false);
  assert.equal((await s.call('verify', token)).body.valid, false);
});

test('no browser code stores the password any more', () => {
  const files = fs.readdirSync('src', { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f));
  const hits = files.filter((f) => fs.readFileSync(path.join('src', f), 'utf8').includes('pakdee_user_password'));
  assert.deepEqual(hits.map((f) => f.replace(/\\/g, '/')), ['lib/account-auth.ts']); // เหลือที่เดียว: ลบของเก่าทิ้ง
});
