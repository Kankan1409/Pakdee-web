/**
 * กติกาแพ็กเกจแบบไม่พึ่งฐานข้อมูล (ใช้ได้ทั้งเซิร์ฟเวอร์และเบราว์เซอร์ + ทดสอบง่าย)
 * - ไม่มีแถว subscription = สาขาของเดิม → ใช้ได้ ไม่หมดอายุ
 * - มีวันหมดอายุ + เลยแล้ว = ล็อก (หมดทดลอง / หมดอายุ / ยังไม่ชำระ)
 * - รายเดือน / รายปี (ผู้ใช้กำหนด 2026-12-24): หมดแล้วใช้ต่อได้อีก 7 วันก่อนล็อก · รายปีหมดสิ้นเดือน · ทดลอง/ยังไม่ชำระ/กำหนดวันเอง ล็อกทันที
 */

export const TRIAL_DAYS = 30;
/** รายเดือน / รายปี: หมดอายุแล้วใช้ต่อได้อีกกี่วันก่อนล็อก */
export const GRACE_DAYS = 7;
export const hasGrace = (period: unknown) => period === "monthly" || period === "yearly";
const DAY_MS = 86_400_000;
const BKK_MS = 7 * 3_600_000;

/**
 * วันหมดอายุใหม่: ต่อจากของเดิมถ้าแพ็กเกจเดิม + ยังไม่หมด (รวมช่วงทดลอง) · ไม่งั้นเริ่มนับจากวันนี้
 * - รายเดือน = +1 เดือน
 * - รายปี = +1 ปี แล้วปัดไปสิ้นเดือน 23:59:59 น. เวลาไทย (22 ม.ค. 2570 → 31 ม.ค. 2571)
 * - จ่ายช่วงผ่อนผัน 7 วัน = ต่อจากวันหมดเดิม (ไม่ได้วันเพิ่มฟรีจากการจ่ายช้า)
 */
export function nextExpiry(
  period: "monthly" | "yearly",
  current?: { plan?: string; period?: string | null; expires_at?: string | null } | null,
  plan?: string
): Date {
  const now = Date.now();
  const curEnd = current?.expires_at ? new Date(current.expires_at).getTime() : 0;
  const grace = hasGrace(current?.period) ? GRACE_DAYS * DAY_MS : 0;
  const start = new Date(current?.plan === plan && curEnd + grace > now ? curEnd : now);
  if (period === "yearly") {
    const bkk = new Date(start.getTime() + BKK_MS);
    return new Date(Date.UTC(bkk.getUTCFullYear() + 1, bkk.getUTCMonth() + 1, 0, 23, 59, 59) - BKK_MS);
  }
  start.setMonth(start.getMonth() + 1);
  return start;
}

export interface TrialInfo {
  /** ready = มีสิทธิ์ทดลองแต่ยังไม่เริ่มนับ (เริ่มตอนสร้างสาขาแรก) · active = กำลังทดลอง · ended = หมดแล้ว */
  state: "ready" | "active" | "ended";
  /** เศษของวันนับเป็น 1 วัน (วิธีเดียวกับแถบเตือนใกล้หมด) */
  daysLeft: number;
  expiresAt: string | null;
}

/** ช่วงทดลองฟรีของบัญชี สำหรับแสดงผล · ไม่เกี่ยวกับทดลอง (ซื้อแล้ว / ยังไม่ชำระ / ของเดิม) = null */
export function trialInfo(
  account: { period?: string | null; expiresAt?: string | null; trialReady?: boolean } | null | undefined,
  now: number = Date.now()
): TrialInfo | null {
  if (account?.trialReady) return { state: "ready", daysLeft: TRIAL_DAYS, expiresAt: null };
  if (account?.period !== "trial" || !account.expiresAt) return null;
  const left = new Date(account.expiresAt).getTime() - now;
  if (!Number.isFinite(left)) return null;
  return { state: left > 0 ? "active" : "ended", daysLeft: Math.max(0, Math.ceil(left / DAY_MS)), expiresAt: account.expiresAt };
}

export function branchLockState(
  sub: { expires_at?: string | null; period?: string | null } | null | undefined,
  now: number = Date.now()
): {
  locked: boolean;
  trial: boolean;
  expiresAt: string | null;
  /** หมดอายุแล้วแต่ยังใช้ได้ (รายเดือน / รายปี) → ล็อกเมื่อถึงเวลานี้ · ไม่อยู่ในช่วงผ่อนผัน = null */
  graceUntil: string | null;
} {
  if (!sub) return { locked: false, trial: false, expiresAt: null, graceUntil: null };
  const exp = sub.expires_at ? new Date(sub.expires_at).getTime() : NaN;
  const lockAt = exp + (hasGrace(sub.period) ? GRACE_DAYS * DAY_MS : 0);
  const expired = Number.isFinite(exp) && exp <= now;
  const locked = expired && lockAt <= now;
  return {
    locked,
    trial: sub.period === "trial" && !locked,
    expiresAt: sub.expires_at || null,
    graceUntil: expired && !locked ? new Date(lockAt).toISOString() : null,
  };
}

/**
 * แพ็กเกจต่อบัญชี (ผู้ใช้กำหนด 2026-12-04): แพ็กเกจ + วันหมดอายุเป็นของ "บัญชีเจ้าของ" ใช้ร่วมกันทุกสาขา
 * จำนวนสาขาที่สร้างได้: STARTER 1 · PRO 3 · ELITE ไม่จำกัด
 * (ผู้ดูแล: STARTER 0 · PRO สาขาละ 1 · ELITE ไม่จำกัด — src/lib/staff.ts)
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
