/**
 * ประเภทการเช่าของสาขา (ผู้ใช้ขอ 2026-12-04): เลือกตอนสร้างสาขา / แก้ที่ ตั้งค่า → อาคาร & ทั่วไป
 *   both    = มีทั้งรายเดือนและรายวัน (ค่าเริ่มต้น — สาขาเดิมทั้งหมด)
 *   monthly = รายเดือนอย่างเดียว → ซ่อนปฏิทินรายวัน / ปุ่มจองรายวัน / ราคารายวัน
 *   daily   = รายวันอย่างเดียว → ซ่อนจดมิเตอร์ / สัญญาเช่า / สรุปย้ายออก / ปุ่มทำสัญญา / ค่าเช่ารายเดือน
 */
export type RentalMode = "both" | "monthly" | "daily";

export const RENTAL_MODES: { id: RentalMode; label: string; hint: string }[] = [
  { id: "both", label: "รายเดือน + รายวัน", hint: "มีทั้งสองแบบ" },
  { id: "monthly", label: "รายเดือนอย่างเดียว", hint: "ซ่อนเมนู/ปุ่มรายวัน" },
  { id: "daily", label: "รายวันอย่างเดียว", hint: "ซ่อนสัญญา/มิเตอร์/ย้ายออก" },
];

export const normalizeRentalMode = (v: unknown): RentalMode => (v === "monthly" || v === "daily" ? v : "both");
export const hasMonthly = (mode: unknown) => normalizeRentalMode(mode) !== "daily";
export const hasDaily = (mode: unknown) => normalizeRentalMode(mode) !== "monthly";

/** แท็บ (เมนู) ที่ซ่อนตามประเภทการเช่า */
export function rentalHiddenTabs(mode: unknown): string[] {
  const m = normalizeRentalMode(mode);
  if (m === "monthly") return ["daily"];
  if (m === "daily") return ["meter", "leases", "checkout"];
  return [];
}
