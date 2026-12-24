// ชื่อบนหัวเว็บเคยขึ้น "ผังห้องพัก" ในหน้าที่ลืมใส่ชื่อ → ทุกหน้าต้องมีชื่อใน ROUTE_CONFIG
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('every page has its own title in ROUTE_CONFIG', () => {
  const page = fs.readFileSync('src/app/page.tsx', 'utf8');
  const config = page.match(/const ROUTE_CONFIG[^=]*= \{([\s\S]*?)\n  \};/)[1];
  const titles = new Map([...config.matchAll(/^\s*"?([a-z-]+)"?: \{ path: "[^"]+", title: "([^"]+)" \}/gm)].map((m) => [m[1], m[2]]));
  const tabs = new Set([...page.matchAll(/currentTab === "([a-z-]+)"/g)].map((m) => m[1]));

  assert.ok(tabs.size > 15);
  for (const tab of tabs) assert.ok(titles.has(tab), `no title for "${tab}"`);
  assert.equal(new Set(titles.values()).size, titles.size, 'two pages share a title');
});
