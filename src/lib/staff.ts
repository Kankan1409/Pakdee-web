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

/** ชื่อบทบาทที่แสดงในหน้าเว็บ */
export const STAFF_ROLE_TITLE = "ผู้จัดการ / ลูกน้อง (Staff)";
