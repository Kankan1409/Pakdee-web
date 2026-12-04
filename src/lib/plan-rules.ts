/**
 * กติกาแพ็กเกจแบบไม่พึ่งฐานข้อมูล (ใช้ได้ทั้งเซิร์ฟเวอร์และเบราว์เซอร์ + ทดสอบง่าย)
 * - ไม่มีแถว subscription = สาขาของเดิม → ใช้ได้ ไม่หมดอายุ
 * - มีวันหมดอายุ + เลยแล้ว = ล็อก (หมดทดลอง / หมดอายุ / ยังไม่ชำระ)
 */

export const TRIAL_DAYS = 30;

export function branchLockState(
  sub: { expires_at?: string | null; period?: string | null } | null | undefined,
  now: number = Date.now()
): { locked: boolean; trial: boolean; expiresAt: string | null } {
  if (!sub) return { locked: false, trial: false, expiresAt: null };
  const exp = sub.expires_at ? new Date(sub.expires_at).getTime() : NaN;
  const locked = Number.isFinite(exp) && exp <= now;
  return { locked, trial: sub.period === "trial" && !locked, expiresAt: sub.expires_at || null };
}

/**
 * แพ็กเกจต่อบัญชี (ผู้ใช้กำหนด 2026-12-04): แพ็กเกจ + วันหมดอายุเป็นของ "บัญชีเจ้าของ" ใช้ร่วมกันทุกสาขา
 * จำนวนสาขาที่สร้างได้: STARTER 1 · PRO 3 · ELITE ไม่จำกัด
 * (ลูกน้อง: STARTER 0 · PRO สาขาละ 1 · ELITE ไม่จำกัด — src/lib/staff.ts)
 */
export const PLAN_BRANCH_LIMIT: Record<string, number> = { starter: 1, pro: 3, elite: Infinity };
export const branchLimitOf = (plan: unknown) => PLAN_BRANCH_LIMIT[String(plan || "starter").toLowerCase()] ?? 1;
/** แถว plan_subscriptions ของ "ทั้งบัญชี" ใช้ property_id = "*<รหัสบัญชี>" (ไม่ชนคีย์หลักเดิม — ไม่ต้องรัน SQL) */
export const accountSubId = (accountId: string) => `*${accountId}`;
export const isAccountSubId = (propertyId: unknown) => String(propertyId || "").startsWith("*");
const PLAN_RANK: Record<string, number> = { starter: 1, pro: 2, elite: 3 };
/** แพ็กเกจที่สูงที่สุดในรายการ (ใช้ย้ายจากแพ็กเกจต่อสาขาเดิม) */
export function bestPlan(plans: unknown[]): "starter" | "pro" | "elite" {
  let best: "starter" | "pro" | "elite" = "starter";
  for (const p of plans) {
    const k = String(p || "").toLowerCase();
    if ((PLAN_RANK[k] || 0) > PLAN_RANK[best]) best = k as typeof best;
  }
  return best;
}
