const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const ex = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/contract-number.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: ex, Date });
const next = ex.nextContractNumber;
const d2026 = new Date('2026-12-03T05:00:00Z');

test('first contract of a room in a year is 001', () => {
  assert.equal(next([], 'A1', d2026), 'CT-2026-A1-001');
});
test('counts per room per year (3 digits), continues after the 2-digit ones, ignores old random numbers', () => {
  const list = [
    { contractNumber: 'CT-2026-A1-001' },
    { contractNumber: 'CT-2026-A1-002-R1' },
    { contractNumber: 'CT-2026-A1-295' },
    { contractNumber: 'CT-2026-A2-01' },
    { contractNumber: 'CT-2025-A1-009' },
  ];
  assert.equal(next(list, 'A1', d2026), 'CT-2026-A1-003');
  assert.equal(next(list, 'A2', d2026), 'CT-2026-A2-002');
});
test('new year starts at 001 (Bangkok time)', () => {
  assert.equal(next([{ contractNumber: 'CT-2026-A1-005' }], 'A1', new Date('2026-12-31T18:00:00Z')), 'CT-2027-A1-001');
});
