/**
 * ชื่อรายการในบิลตอน "แสดงให้คนอ่าน" (หน้าเว็บ / LINE / ใบเสร็จ)
 * ชื่อที่เก็บจริงยังเป็น "ยอดค้างชำระยกมา (INV-...)" เพราะระบบใช้เลขบิลในวงเล็บจับคู่กับบิลเก่า
 * (src/app/page.tsx, invoices-billing-view.tsx) — เปลี่ยนเฉพาะตอนแสดง (ผู้ใช้ขอ 2026-12-03)
 */
export function displayItemName(name: unknown): string {
  const s = String(name ?? "");
  if (/^ยอดค้างชำระยกมา\b/.test(s) || s.startsWith("ยอดค้างชำระยกมา")) return "ยอดค้างชำระเดือนที่แล้ว";
  return s;
}
