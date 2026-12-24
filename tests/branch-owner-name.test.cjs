// แก้สาขาจากปุ่มดินสอแล้วชื่อเจ้าของที่ตั้งในหน้าตั้งค่าหาย
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app.cjs');

/** สาขาหลังรีเฟรช: ตาราง properties ไม่มีชื่อเจ้าของ มีแต่ใน branch_settings */
async function openBranches(ownerName) {
  const query = { then: (ok, fail) => Promise.resolve({ data: [], error: null }).then(ok, fail) };
  for (const m of ['select', 'order', 'limit', 'range', 'in', 'eq', 'not', 'insert', 'delete', 'update', 'upsert', 'maybeSingle']) {
    query[m] = () => query;
  }
  const { DatabaseService } = loadApp('src/lib/database.service.ts', { '@/lib/supabase': { supabase: { from: () => query } } }, '2026-12-24T05:00:00Z');
  await DatabaseService.persistBatch({
    pakdee_dev_properties: [{ id: 'P0001', name: 'สาขา 1' }],
    [DatabaseService.getBranchSettingsKey('P0001')]: { branchName: 'สาขา 1', ownerName },
  });
  const branch = async () => (await DatabaseService.getAllProperties())[0];
  return { DatabaseService, branch };
}

test('the branch edit form gets the owner name from settings, and saving it untouched keeps the name', async () => {
  const { DatabaseService, branch } = await openBranches('สมชาย ใจดี');
  const form = await branch();
  assert.equal(form.ownerName, 'สมชาย ใจดี');

  await DatabaseService.updateProperty('P0001', { name: 'สาขา 1 ใหม่', ownerName: (form.ownerName || '').trim() });
  const settings = await DatabaseService.getOwnBranchSettings(null, 'P0001');
  assert.equal(settings.ownerName, 'สมชาย ใจดี');
  assert.equal(settings.branchName, 'สาขา 1 ใหม่');
});

test('an owner name changed or cleared in settings shows in the branch edit form', async () => {
  const { DatabaseService, branch } = await openBranches('สมชาย ใจดี');
  await DatabaseService.updateProperty('P0001', { ownerName: 'สมชาย ใจดี' });
  await DatabaseService.updateBranchSettings({ ownerName: 'สมหญิง' }, 'P0001');
  assert.equal((await branch()).ownerName, 'สมหญิง');
  await DatabaseService.updateBranchSettings({ ownerName: '' }, 'P0001');
  assert.equal((await branch()).ownerName, '');
});
