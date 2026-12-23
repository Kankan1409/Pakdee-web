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

/**
 * ประเภทการเช่าของ "ห้อง" (ผู้ใช้ขอ 2026-12-23: แยกชั้นรายเดือน/รายวัน เช่น ชั้น 1 รายเดือน ชั้น 2 รายวัน)
 * ใช้เฉพาะสาขาแบบ "รายเดือน + รายวัน" — สาขาแบบเดียว ห้องทุกห้องเป็นแบบของสาขา
 * ห้องไม่ได้กำหนด (ห้องเก่า) = ได้ทั้งสองแบบ
 */
export function roomRentalMode(room: { rentalType?: unknown } | null | undefined, branchMode: unknown): RentalMode {
  const b = normalizeRentalMode(branchMode);
  if (b !== "both") return b;
  return normalizeRentalMode(room?.rentalType);
}
export const roomAllowsMonthly = (room: { rentalType?: unknown } | null | undefined, branchMode: unknown) =>
  hasMonthly(roomRentalMode(room, branchMode));
export const roomAllowsDaily = (room: { rentalType?: unknown } | null | undefined, branchMode: unknown) =>
  hasDaily(roomRentalMode(room, branchMode));

/** ตัวเลือกประเภทการเช่าของห้อง (ฟอร์มเพิ่มห้อง / แก้ไขห้อง) */
export const ROOM_RENTAL_OPTIONS: { id: RentalMode; label: string }[] = [
  { id: "monthly", label: "รายเดือน" },
  { id: "daily", label: "รายวัน" },
  { id: "both", label: "ได้ทั้งคู่" },
];
