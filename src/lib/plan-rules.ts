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
