const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(env, now = Date.now, file = 'src/lib/impersonation.ts') {
  const exports = {};
  const src = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(src, { exports, Buffer, process: { env }, require: (n) => (n === '@/lib/password' ? load(env, now, 'src/lib/password.ts') : require(n)), Date: { now } });
  return exports;
}
const env = { SUPABASE_SERVICE_ROLE_KEY: 'service-key-for-test' };

test('token opens only the account it was issued for', () => {
  const imp = load(env);
  const { token } = imp.createImpersonationToken('U0002', 'พี่บี');
  assert.equal(imp.accountSecretMatches('U0002', 'realpass', token), true);
  assert.equal(imp.accountSecretMatches('U0001', 'realpass', token), false);
  const v = imp.verifyImpersonationToken(token);
  assert.equal(v.accountId, 'U0002');
  assert.equal(v.devName, 'พี่บี');
});

test('real password still works and wrong password fails', () => {
  const imp = load(env);
  assert.equal(imp.accountSecretMatches('U0001', 'realpass', 'realpass'), true);
  assert.equal(imp.accountSecretMatches('U0001', 'realpass', 'nope'), false);
  assert.equal(imp.accountSecretMatches('U0001', '', ''), false);
});

test('forged or tampered token is refused', () => {
  const imp = load(env);
  const { token } = imp.createImpersonationToken('U0002', 'dev');
  const [payload, mac] = token.slice(4).split('.');
  const forgedPayload = Buffer.from(JSON.stringify({ u: 'U0001', d: 'dev', e: Date.now() + 1e9 })).toString('base64url');
  assert.equal(imp.verifyImpersonationToken(`imp:${forgedPayload}.${mac}`), null);
  assert.equal(imp.verifyImpersonationToken(`imp:${payload}.AAAA`), null);
  // กุญแจจากเซิร์ฟเวอร์อื่น (secret ต่างกัน) ใช้ไม่ได้
  const other = load({ SUPABASE_SERVICE_ROLE_KEY: 'another-key' });
  assert.equal(other.verifyImpersonationToken(token), null);
});

test('token expires after 8 hours', () => {
  let t = 1_000_000;
  const imp = load(env, () => t);
  const { token } = imp.createImpersonationToken('U0002', 'dev');
  t += 7 * 3600_000;
  assert.ok(imp.verifyImpersonationToken(token));
  t += 2 * 3600_000;
  assert.equal(imp.verifyImpersonationToken(token), null);
});

test('no server key = no tokens at all', () => {
  const imp = load({});
  assert.equal(imp.createImpersonationToken('U0001', 'dev'), null);
});
