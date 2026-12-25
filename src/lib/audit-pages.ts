/**
 * "หน้า" ของ log ลูกค้า (audit_logs.page) = รหัสแท็บในเมนูข้างของลูกค้า
 * dev กรอง log ตามหน้าได้ และพูดชื่อเดียวกับที่ลูกค้าเห็นบนจอ
 */
export const AUDIT_PAGES: { id: string; label: string }[] = [
  { id: "dashboard", label: "แดชบอร์ด" },
  { id: "room-grid", label: "ผังห้องพัก" },
  { id: "daily", label: "จองรายวัน" },
  { id: "meter", label: "จดมิเตอร์" },
  { id: "invoices", label: "ใบแจ้งหนี้ & บิล" },
  { id: "slips", label: "ตรวจสลิป" },
  { id: "receipts", label: "ใบเสร็จ" },
  { id: "tenants", label: "ทะเบียนผู้เช่า" },
  { id: "leases", label: "สัญญาเช่า" },
  { id: "checkout", label: "ย้ายออก" },
  { id: "cleaning", label: "แม่บ้าน" },
  { id: "repairs", label: "แจ้งซ่อม" },
  { id: "reports", label: "รายรับ-รายจ่าย" },
  { id: "broadcast", label: "บรอดแคสต์" },
  { id: "settings", label: "ตั้งค่าหอพัก" },
  { id: "billing", label: "แพ็กเกจ" },
  { id: "branches", label: "เลือก / จัดการสาขา" },
];

const PAGE_IDS = new Set(AUDIT_PAGES.map((p) => p.id));
/** หน้าย่อยที่ไม่มีในเมนู → หน้าหลักของมัน */
const PAGE_ALIAS: Record<string, string> = { "tenant-new": "tenants", meters: "meter" };

/** รหัสหน้าที่รู้จัก หรือ "" */
export function normalizeAuditPage(page: unknown): string {
  const id = String(page || "");
  const main = PAGE_ALIAS[id] || id;
  return PAGE_IDS.has(main) ? main : "";
}

export const auditPageLabel = (id: string) => AUDIT_PAGES.find((p) => p.id === id)?.label || "ไม่ระบุหน้า";

/** หน้าที่ลูกค้าเปิดอยู่ตอนนี้ (page.tsx ตั้งทุกครั้งที่เปลี่ยนแท็บ) — ฝั่งเซิร์ฟเวอร์ไม่มี */
let currentPage = "";
export function setAuditPage(page: string): void {
  if (typeof window !== "undefined") currentPage = normalizeAuditPage(page);
}
export const getAuditPage = () => currentPage;

/**
 * เดาหน้าจากเนื้อหา log — ใช้กับ log เก่าที่ไม่มี page และ log จากระบบ/LINE
 * (log เก่าบันทึกจองรายวัน / ย้ายออก / บรอดแคสต์ เป็นหมวด ROOM เหมือนกันหมด จึงต้องดูข้อความ)
 */
export function guessAuditPage(entity: string, description: string): string {
  const text = String(description || "");
  if (/จองรายวัน|เข้าพักรายวัน/.test(text)) return "daily";
  switch (entity) {
    case "ROOM":
      if (text.startsWith("ส่งบรอดแคสต์")) return "broadcast";
      if (text.startsWith("สรุปย้ายออก")) return "checkout";
      return "room-grid";
    case "TENANT":
      return "tenants";
    case "CONTRACT":
      return "leases";
    case "REPAIR":
      return "repairs";
    case "METER":
      return "meter";
    case "INVOICE":
      return "invoices";
    case "SETTINGS":
      return /^(สร้างสาขา|ลบข้อมูลสาขา|ลบสาขา)/.test(text) ? "branches" : "settings";
    case "SYSTEM":
      return "settings";
    default:
      return "";
  }
}
