/**
 * บัญชีผู้ดูแล (พนักงานของเจ้าของหอ) — user_profiles.role = "manager"
 *
 * เก็บในแท็ก assigned_branch_ids (แบบเดียวกับรหัสผ่านเดิม):
 *   "pwd:scrypt$..."   รหัสผ่านที่เข้ารหัสแล้ว (src/lib/password.ts) — บัญชีเก่าอาจยังเป็นข้อความตรง ๆ จนกว่าจะเข้าสู่ระบบ
 *   "owner:<U0001>"    เจ้าของที่สร้างบัญชีนี้ (ผู้ดูแลใช้ฐานข้อมูล/สาขาของเจ้าของคนนี้)
 *   "all"              ดูแลได้ทุกสาขาของเจ้าของ (รวมสาขาที่เพิ่มทีหลัง)
 *   "P0001", "P0002"   ดูแลได้เฉพาะสาขาเหล่านี้
 *   "page:<tab>"       หน้าที่ผู้ดูแลเข้าได้ (เจ้าของเลือก 2026-12-04) — ไม่มีแท็ก page: เลย = เข้าได้ทุกหน้า (บัญชีเดิม)
 *   "perm:<action>"    สิทธิ์เพิ่มเติม เช่น "perm:bank" = แก้บัญชีธนาคาร/พร้อมเพย์ได้
 *
 * สิทธิ์ผู้ดูแล (เจ้าของเลือก 2026-12-02): ทำได้ทุกอย่างในสาขาที่ดูแล ยกเว้น
 *   - ปุ่ม "รีเซ็ตระบบ"
 *   - ตั้งค่าบัญชีธนาคาร / พร้อมเพย์
 *   - จัดการบัญชีผู้ดูแล
 */

export const STAFF_ROLE = "manager";
export const ALL_BRANCHES = "all";

export interface StaffTags {
  password: string;
  ownerId: string;
  branches: string[]; // ["all"] หรือ รหัสสาขา
  /** หน้าที่เข้าได้ · null = ทุกหน้า (บัญชีเดิมก่อนมีการเลือกสิทธิ์) */
  pages?: string[] | null;
  /** สิทธิ์เพิ่มเติม (STAFF_ACTIONS) */
  perms?: string[];
}

/** หน้าที่เจ้าของเลือกให้ผู้ดูแลเห็นได้ (id = แท็บใน sidebar) */
export const STAFF_PAGES: { id: string; label: string; group: string }[] = [
  { id: "dashboard", label: "แดชบอร์ดภาพรวม (ยอดเงิน)", group: "หลัก & ผังห้อง" },
  { id: "room-grid", label: "ผังสถานะห้องพัก", group: "หลัก & ผังห้อง" },
  { id: "daily", label: "ปฏิทินจองรายวัน", group: "หลัก & ผังห้อง" },
  { id: "meter", label: "จดมิเตอร์น้ำ-ไฟ", group: "มิเตอร์ & การเงิน" },
  { id: "invoices", label: "ใบแจ้งหนี้ & บิล", group: "มิเตอร์ & การเงิน" },
  { id: "slips", label: "ตรวจสลิปโอนเงิน", group: "มิเตอร์ & การเงิน" },
  { id: "receipts", label: "ออกใบเสร็จรับเงิน", group: "มิเตอร์ & การเงิน" },
  { id: "tenants", label: "ทะเบียนผู้เช่า (+ ลงทะเบียนผู้เช่าใหม่)", group: "ผู้เช่า & การปฏิบัติงาน" },
  { id: "leases", label: "สัญญาเช่าดิจิทัล", group: "ผู้เช่า & การปฏิบัติงาน" },
  { id: "checkout", label: "สรุปย้ายออก & คืนประกัน", group: "ผู้เช่า & การปฏิบัติงาน" },
  { id: "cleaning", label: "งานแม่บ้านทำความสะอาด", group: "ผู้เช่า & การปฏิบัติงาน" },
  { id: "repairs", label: "แจ้งซ่อมบำรุงห้องพัก", group: "ผู้เช่า & การปฏิบัติงาน" },
  { id: "reports", label: "บัญชีรายรับ-รายจ่าย & กำไรขาดทุน", group: "รายงาน & ตั้งค่า" },
  { id: "broadcast", label: "บรอดแคสต์ LINE OA", group: "รายงาน & ตั้งค่า" },
  { id: "settings", label: "ตั้งค่าหอพัก & LINE OA", group: "รายงาน & ตั้งค่า" },
];
export const STAFF_PAGE_IDS = STAFF_PAGES.map((p) => p.id);

/** สิทธิ์เพิ่มเติมที่เจ้าของเปิดให้ได้ */
export const STAFF_ACTIONS: { id: string; label: string }[] = [
  { id: "bank", label: "แก้บัญชีธนาคาร / พร้อมเพย์ (ในหน้าตั้งค่า)" },
  // เปลี่ยน รายเดือน / รายวัน / ทั้งสองแบบ ของสาขา (ผู้ใช้ขอ 2026-12-22 — เจ้าของได้เสมอ ผู้ดูแลต้องได้รับอนุญาต)
  { id: "rental", label: "เปลี่ยนประเภทการเช่าของสาขา (รายเดือน / รายวัน) — ในหน้าตั้งค่า" },
];

/** หน้าย่อยที่ใช้สิทธิ์ของหน้าหลัก */
const PAGE_ALIAS: Record<string, string> = { "tenant-new": "tenants" };

/** ผู้ดูแลเข้าหน้านี้ได้ไหม · allowed = undefined → ได้ทุกหน้า · หน้าที่ไม่อยู่ในรายการ (เช่น plan-locked) → ได้ */
export function staffCanOpenTab(allowed: string[] | undefined | null, tab: string): boolean {
  if (!allowed) return true;
  const id = PAGE_ALIAS[tab] || tab;
  if (id === "billing") return false; // แพ็กเกจ = เจ้าของเท่านั้น
  if (!STAFF_PAGE_IDS.includes(id)) return true;
  return allowed.includes(id);
}

export function parseStaffTags(tags: unknown): StaffTags {
  const arr = Array.isArray(tags) ? tags.map((t) => String(t)) : [];
  const pages = arr.filter((t) => t.startsWith("page:")).map((t) => t.slice(5));
  return {
    password: arr.find((t) => t.startsWith("pwd:"))?.slice(4) || "",
    ownerId: arr.find((t) => t.startsWith("owner:"))?.slice(6) || "",
    branches: arr.filter((t) => !t.startsWith("pwd:") && !t.startsWith("owner:") && !t.startsWith("page:") && !t.startsWith("perm:")),
    pages: pages.length > 0 ? pages : null,
    perms: arr.filter((t) => t.startsWith("perm:")).map((t) => t.slice(5)),
  };
}

export function buildStaffTags(t: StaffTags): string[] {
  const branches = t.branches.includes(ALL_BRANCHES) ? [ALL_BRANCHES] : Array.from(new Set(t.branches));
  const pages = t.pages ? Array.from(new Set(t.pages)).map((p) => `page:${p}`) : [];
  const perms = Array.from(new Set(t.perms || [])).map((p) => `perm:${p}`);
  return [...branches, ...pages, ...perms, `owner:${t.ownerId}`, `pwd:${t.password}`];
}

/** ผู้ดูแลดูแลสาขานี้ได้ไหม (เช็กสาขาเป็นของเจ้าของแยกต่างหาก) */
export function staffCoversBranch(branches: string[] | undefined, propertyId: string): boolean {
  const list = branches || [];
  return list.includes(ALL_BRANCHES) || list.includes(String(propertyId));
}

/**
 * จำนวนผู้ดูแลตามแพ็กเกจของสาขา (ผู้ใช้กำหนด 2026-12-03)
 *   STARTER = เพิ่มผู้ดูแลไม่ได้ · PRO = สาขาละ 1 คน · ELITE = ไม่จำกัด
 * ผู้ดูแล "ทุกสาขา" นับเป็น 1 คนในทุกสาขาของเจ้าของ · นับเฉพาะผู้ดูแลที่เปิดใช้งาน
 */
export const PLAN_STAFF_LIMIT: Record<string, number> = { starter: 0, pro: 1, elite: Infinity };
export const PLAN_LABEL: Record<string, string> = { starter: "STARTER", pro: "PRO", elite: "ELITE" };

export const staffLimitOf = (plan: unknown) => PLAN_STAFF_LIMIT[String(plan || "pro").toLowerCase()] ?? 1;

export function staffQuotaError(
  ownerBranches: { id: string; name: string; plan?: string }[],
  otherActiveStaff: { name: string; branches: string[] }[],
  newBranches: string[]
): string | null {
  const covers = (list: string[], id: string) => list.includes(ALL_BRANCHES) || list.includes(id);
  for (const b of ownerBranches) {
    if (!covers(newBranches, b.id)) continue;
    const limit = staffLimitOf(b.plan);
    const plan = PLAN_LABEL[String(b.plan || "pro").toLowerCase()] || String(b.plan || "PRO").toUpperCase();
    if (limit === 0) {
      return `สาขา "${b.name}" ใช้แพ็กเกจ ${plan} — เพิ่มผู้ดูแลไม่ได้ (อัปเกรดเป็น PRO หรือ ELITE ก่อน)`;
    }
    const taken = otherActiveStaff.filter((s) => covers(s.branches, b.id));
    if (taken.length >= limit) {
      return `สาขา "${b.name}" ใช้แพ็กเกจ ${plan} — มีผู้ดูแลได้ ${limit} คน (มี ${taken.map((s) => s.name).join(", ")} อยู่แล้ว) · อัปเกรดเป็น ELITE เพื่อเพิ่มได้ไม่จำกัด`;
    }
  }
  return null;
}

/** ชื่อบทบาทที่แสดงในหน้าเว็บ */
export const STAFF_ROLE_TITLE = "ผู้จัดการ / ผู้ดูแล (Staff)";
