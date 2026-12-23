/**
 * รหัสสาขาใน URL (ผู้ใช้ขอ 2026-12-23): 192.168.7.126:3000/P0001/rooms
 * - หน้าในระบบหลังเลือกสาขาเป็น /<รหัสสาขา>/<หน้า> → รีเฟรชแล้วอยู่สาขาเดิม, เปิดหลายแท็บคนละสาขาได้, ส่งลิงก์ตรงหน้าได้
 * - รหัสสาขา = P + ตัวเลข (P0001) หรือแบบเก่า prop-1 — ไม่ชนกับหน้าอื่น (/login, /sign, /api ...)
 * - ต้องตรงกับ rewrites ใน next.config.ts
 * - สิทธิ์: เปิดรหัสสาขาที่บัญชีไม่มีสิทธิ์ → page.tsx เด้งไปหน้าเลือกสาขา (ข้อมูลยังกรองตามบัญชีที่ล็อกอินเสมอ)
 */
const BRANCH_SEGMENT = /^\/(P\d{1,10}|prop-\d{1,10})(?=\/|$)/i;

/** รหัสสาขาจาก URL ("/P0001/rooms" → "P0001") · ไม่มี = null */
export function branchIdFromPath(pathname: string): string | null {
  const m = pathname.match(BRANCH_SEGMENT);
  if (!m) return null;
  const id = m[1];
  // P0001 เก็บตัวใหญ่ · prop-1 เก็บตัวเล็ก (ตามรหัสจริงในฐานข้อมูล)
  return /^p\d/i.test(id) ? id.toUpperCase() : id.toLowerCase();
}

/** ตัดรหัสสาขาออกจาก path ("/P0001/rooms" → "/rooms") */
export function stripBranchFromPath(pathname: string): string {
  return pathname.replace(BRANCH_SEGMENT, "") || "/";
}

/** ใส่รหัสสาขาหน้า path ("/rooms" + "P0001" → "/P0001/rooms") */
export function withBranchPath(branchId: string | null | undefined, path: string): string {
  if (!branchId || !BRANCH_SEGMENT.test(`/${branchId}`)) return path;
  return `/${encodeURIComponent(branchId)}${path}`;
}
