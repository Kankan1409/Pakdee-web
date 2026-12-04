const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const ex = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/invoice-number.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: ex });
const next = ex.nextInvoiceNumber;
const isSeries = ex.isInvoiceSeries;
const B = 'INV-202612-A1';

test('first bill of a room/month = -001', () => {
  assert.equal(next([], B), 'INV-202612-A1-001');
});
test('next bills = -002, -003', () => {
  assert.equal(next([`${B}-001`], B), 'INV-202612-A1-002');
  assert.equal(next([`${B}-001`, `${B}-002`], B), 'INV-202612-A1-003');
});
test('old plain / 4-digit time numbers do not count as a sequence', () => {
  assert.equal(next([B, `${B}-2976`], B), 'INV-202612-A1-001');
  assert.equal(next([B, `${B}-2976`, `${B}-001`], B), 'INV-202612-A1-002');
});
test('series: old and new numbers of the same room belong together, other rooms do not', () => {
  assert.equal(isSeries(B, B), true);
  assert.equal(isSeries(`${B}-001`, B), true);
  assert.equal(isSeries(`${B}-2976`, B), true);
  assert.equal(isSeries('INV-202612-A10-001', B), false);
  assert.equal(isSeries('INV-202612-A1-B-001', B), false);
});
