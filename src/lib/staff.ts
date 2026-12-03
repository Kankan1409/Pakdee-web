/**
 * บัญชีลูกน้อง (พนักงานของเจ้าของหอ) — user_profiles.role = "manager"
 *
 * เก็บในแท็ก assigned_branch_ids (แบบเดียวกับรหัสผ่านเดิม):
 *   "pwd:<รหัสผ่าน>"   รหัสผ่าน
 *   "owner:<U0001>"    เจ้าของที่สร้างบัญชีนี้ (ลูกน้องใช้ฐานข้อมูล/สาขาของเจ้าของคนนี้)
 *   "all"              ดูแลได้ทุกสาขาของเจ้าของ (รวมสาขาที่เพิ่มทีหลัง)
 *   "P0001", "P0002"   ดูแลได้เฉพาะสาขาเหล่านี้
 *
 * สิทธิ์ลูกน้อง (เจ้าของเลือก 2026-12-02): ทำได้ทุกอย่างในสาขาที่ดูแล ยกเว้น
 *   - ปุ่ม "รีเซ็ตระบบ"
 *   - ตั้งค่าบัญชีธนาคาร / พร้อมเพย์
 *   - จัดการบัญชีลูกน้อง
 */

export const STAFF_ROLE = "manager";
export const ALL_BRANCHES = "all";

export interface StaffTags {
  password: string;
  ownerId: string;
  branches: string[]; // ["all"] หรือ รหัสสาขา
}

export function parseStaffTags(tags: unknown): StaffTags {
  const arr = Array.isArray(tags) ? tags.map((t) => String(t)) : [];
  return {
    password: arr.find((t) => t.startsWith("pwd:"))?.slice(4) || "",
    ownerId: arr.find((t) => t.startsWith("owner:"))?.slice(6) || "",
    branches: arr.filter((t) => !t.startsWith("pwd:") && !t.startsWith("owner:")),
  };
}

export function buildStaffTags(t: StaffTags): string[] {
  const branches = t.branches.includes(ALL_BRANCHES) ? [ALL_BRANCHES] : Array.from(new Set(t.branches));
  return [...branches, `owner:${t.ownerId}`, `pwd:${t.password}`];
}

/** ลูกน้องดูแลสาขานี้ได้ไหม (เช็กสาขาเป็นของเจ้าของแยกต่างหาก) */
export function staffCoversBranch(branches: string[] | undefined, propertyId: string): boolean {
  const list = branches || [];
  return list.includes(ALL_BRANCHES) || list.includes(String(propertyId));
}

/**
 * จำนวนลูกน้องตามแพ็กเกจของสาขา (ผู้ใช้กำหนด 2026-12-03)
 *   STARTER = เพิ่มลูกน้องไม่ได้ · PRO = สาขาละ 1 คน · ELITE = ไม่จำกัด
 * ลูกน้อง "ทุกสาขา" นับเป็น 1 คนในทุกสาขาของเจ้าของ · นับเฉพาะลูกน้องที่เปิดใช้งาน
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
      return `สาขา "${b.name}" ใช้แพ็กเกจ ${plan} — เพิ่มลูกน้องไม่ได้ (อัปเกรดเป็น PRO หรือ ELITE ก่อน)`;
    }
    const taken = otherActiveStaff.filter((s) => covers(s.branches, b.id));
    if (taken.length >= limit) {
      return `สาขา "${b.name}" ใช้แพ็กเกจ ${plan} — มีลูกน้องได้ ${limit} คน (มี ${taken.map((s) => s.name).join(", ")} อยู่แล้ว) · อัปเกรดเป็น ELITE เพื่อเพิ่มได้ไม่จำกัด`;
    }
  }
  return null;
}

/** ชื่อบทบาทที่แสดงในหน้าเว็บ */
export const STAFF_ROLE_TITLE = "ผู้จัดการ / ลูกน้อง (Staff)";
