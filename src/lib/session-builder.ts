// ใช้ฝั่งเซิร์ฟเวอร์ — สร้างข้อมูลเข้าสู่ระบบ (session) ของบัญชี แบบเดียวกับที่หน้าเข้าสู่ระบบสร้าง (src/lib/auth-context.tsx)
// ใช้ตอน dev เข้าบัญชีลูกค้าแทน (src/lib/impersonation.ts) — ไม่มีรหัสผ่านอยู่ในผลลัพธ์
import { isReleasedDb } from "@/lib/db-registry";
import { parseStaffTags, STAFF_ROLE_TITLE } from "@/lib/staff";

export function buildSessionForAccount(
  account: any,
  allAccounts: any[],
  impersonatedBy?: string
): { session?: Record<string, unknown>; error?: string } {
  if (!account) return { error: "ไม่พบบัญชีนี้" };
  if (isReleasedDb(account.data_db)) return { error: "บัญชีนี้ถูกคืนฐานแล้ว ไม่มีข้อมูลให้เข้า" };
  const isOwner = (account.role || "owner") === "owner";
  const staff = parseStaffTags(account.assigned_branch_ids);
  const owner = isOwner ? null : allAccounts.find((u) => String(u.id) === staff.ownerId);
  if (!isOwner && !owner) return { error: "ไม่พบบัญชีเจ้าของของผู้ดูแลคนนี้" };
  const dataDb = isOwner ? account.data_db : owner?.data_db;
  const name = String(account.full_name || "");
  return {
    session: {
      id: account.id,
      name,
      email: account.email || `${account.phone}@pakdee.com`,
      phone: account.phone,
      role: isOwner ? "owner" : "manager",
      roleTitle: isOwner ? "เจ้าของหอพัก (Owner / Super Admin)" : STAFF_ROLE_TITLE,
      avatarText: name.slice(0, 2) || "พด",
      assignedBranches: isOwner ? ["all"] : staff.branches,
      ownerId: isOwner ? undefined : String(owner.id),
      ownerPhone: isOwner ? undefined : String(owner.phone || ""),
      ownerName: isOwner ? undefined : String(owner.full_name || ""),
      dataDb: dataDb ? String(dataDb) : undefined,
      allowedTabs: isOwner ? undefined : staff.pages || undefined,
      permissions: {
        canDeleteBranch: true,
        canEditBankSettings: isOwner || (staff.perms || []).includes("bank"),
        canEditRentalMode: isOwner || (staff.perms || []).includes("rental"),
        canViewExecutivePL: true,
        canResetSystem: isOwner,
        canManageManagers: isOwner,
      },
      ...(impersonatedBy ? { impersonatedBy } : {}),
    },
  };
}
