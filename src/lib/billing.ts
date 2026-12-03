// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — แพ็กเกจต่อสาขา (STARTER / PRO / ELITE รายเดือน / รายปี)
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, MAIN_DB_KEY, normalizeDbKey, serviceKeyFor } from "@/lib/db-registry";
import { getSystemSetting, setSystemSetting } from "@/lib/system-settings";
import { branchLockState, TRIAL_DAYS } from "@/lib/plan-rules";

/**
 * กติกา (ผู้ใช้กำหนด 2026-12-03):
 * - ทุกแพ็กเกจต้องจ่าย (Starter / Pro / Elite · รายเดือน / รายปี)
 * - ทดลองฟรี 30 วัน บัญชีละครั้ง เฉพาะสาขาแรก ระดับ Starter
 * - หมดทดลอง / หมดอายุแล้วไม่จ่าย = ล็อกทั้งหมด (เข้าได้แค่หน้าแพ็กเกจ) ข้อมูลไม่หาย · แพ็กเกจไม่ถูกลด (ต่ออายุแล้วใช้ต่อได้เลย)
 * - สาขาที่สร้างก่อนเริ่มเก็บเงิน (billing_start) + ไม่มีแถว subscription = ใช้ได้ไม่หมดอายุแบบเดิม (dev ตั้งวันหมดเองได้)
 *
 * ที่เก็บ:
 * - ราคา + พร้อมเพย์: system_settings "billing_config" · วันเริ่มเก็บเงิน: system_settings "billing_start"
 * - แพ็กเกจที่ใช้ = properties.plan ในฐานสาขา · วันหมดอายุ/รอบ = plan_subscriptions (period: monthly / yearly / trial / unpaid / manual)
 */

export type PaidPlan = "starter" | "pro" | "elite";
export type Period = "monthly" | "yearly";
export const PAID_PLANS: PaidPlan[] = ["starter", "pro", "elite"];

export interface BillingConfig {
  promptpayNumber: string;
  promptpayName: string;
  prices: Record<PaidPlan, Record<Period, number>>;
}

export const BILLING_SETTING_KEY = "billing_config";
const BILLING_START_KEY = "billing_start";
const EMPTY: BillingConfig = {
  promptpayNumber: "",
  promptpayName: "",
  prices: { starter: { monthly: 0, yearly: 0 }, pro: { monthly: 0, yearly: 0 }, elite: { monthly: 0, yearly: 0 } },
};

export function service(dbKey: string) {
  const url = getDbConfig(dbKey).url;
  const key = serviceKeyFor(dbKey);
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
};
const pricesOf = (p: any): BillingConfig["prices"] => ({
  starter: { monthly: num(p?.starter?.monthly), yearly: num(p?.starter?.yearly) },
  pro: { monthly: num(p?.pro?.monthly), yearly: num(p?.pro?.yearly) },
  elite: { monthly: num(p?.elite?.monthly), yearly: num(p?.elite?.yearly) },
});

export async function getBillingConfig(): Promise<BillingConfig> {
  const raw = await getSystemSetting(BILLING_SETTING_KEY);
  try {
    const c = raw ? JSON.parse(raw) : {};
    return { promptpayNumber: String(c.promptpayNumber || "").replace(/\D/g, ""), promptpayName: String(c.promptpayName || ""), prices: pricesOf(c.prices) };
  } catch {
    return EMPTY;
  }
}

export async function saveBillingConfig(input: any): Promise<string | null> {
  const promptpay = String(input?.promptpayNumber || "").replace(/\D/g, "");
  if (promptpay && ![10, 13].includes(promptpay.length)) return "พร้อมเพย์ต้องเป็นเบอร์มือถือ 10 หลัก หรือเลขบัตร/นิติบุคคล 13 หลัก";
  const cfg: BillingConfig = {
    promptpayNumber: promptpay,
    promptpayName: String(input?.promptpayName || "").trim().slice(0, 100),
    prices: pricesOf(input?.prices),
  };
  return setSystemSetting(BILLING_SETTING_KEY, JSON.stringify(cfg));
}

/** วันเริ่มเก็บเงิน: ตั้งครั้งแรกที่ระบบแพ็กเกจทำงาน — สาขาที่สร้างก่อนหน้านี้ = ของเดิม (ไม่หมดอายุ) */
export async function billingStart(): Promise<string> {
  const v = await getSystemSetting(BILLING_START_KEY);
  if (v) return v;
  const now = new Date().toISOString();
  await setSystemSetting(BILLING_START_KEY, now);
  return now;
}

/** วันหมดอายุใหม่: ต่อจากของเดิมถ้าแพ็กเกจเดิม + ยังไม่หมด (รวมช่วงทดลอง Starter) · ไม่งั้นเริ่มนับจากวันนี้ */
export function nextExpiry(period: Period, current?: { plan?: string; expires_at?: string | null } | null, plan?: string): Date {
  const now = Date.now();
  const curEnd = current?.expires_at ? new Date(current.expires_at).getTime() : 0;
  const start = new Date(current?.plan === plan && curEnd > now ? curEnd : now);
  if (period === "yearly") start.setFullYear(start.getFullYear() + 1);
  else start.setMonth(start.getMonth() + 1);
  return start;
}

/**
 * หมดอายุแล้ว = ล็อก (ดู branchLockState) — ไม่ลดแพ็กเกจแล้ว (เดิมลดเป็น Starter ฟรี)
 * คงฟังก์ชันไว้ให้จุดที่เรียกอยู่เดิม (instrumentation / API) ไม่ต้องแก้
 */
export async function applyExpiredPlans(): Promise<number> {
  return 0;
}

/**
 * สาขาใหม่ (สร้างหลังวันเริ่มเก็บเงิน) ที่ยังไม่มีแถว subscription:
 *   บัญชีนี้ยังไม่เคยทดลอง → สาขาแรก (เก่าสุด) ได้ทดลอง Starter 30 วัน
 *   เคยทดลองแล้ว → ล็อกทันที (ต้องซื้อแพ็กเกจก่อนใช้)
 */
export async function ensureBranchSubscriptions(owner: any): Promise<void> {
  const dbKey = normalizeDbKey(owner?.data_db);
  const db = service(dbKey);
  const main = service(MAIN_DB_KEY);
  if (!db || !main || !owner?.id) return;
  const start = await billingStart();
  const { data: props } = await db.from("properties").select("*").eq("owner_id", owner.id);
  const { data: subs, error } = await main.from("plan_subscriptions").select("*").eq("account_id", owner.id);
  if (error) return; // ยังไม่ได้รัน SQL
  const have = new Set((subs || []).filter((s: any) => s.db_key === dbKey).map((s: any) => String(s.property_id)));
  let trialUsed = (subs || []).some((s: any) => s.period === "trial" || s.trial_used === true);
  const fresh = (props || [])
    .filter((p: any) => !have.has(String(p.id)) && p.created_at && String(p.created_at) >= start)
    .sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)));
  for (const p of fresh) {
    const trial = !trialUsed;
    const expires = trial ? new Date(Date.now() + TRIAL_DAYS * 86400_000) : new Date();
    await db.from("properties").update({ plan: "starter" }).eq("id", p.id);
    await main.from("plan_subscriptions").upsert(
      {
        db_key: dbKey,
        property_id: String(p.id),
        account_id: owner.id,
        plan: "starter",
        period: trial ? "trial" : "unpaid",
        expires_at: expires.toISOString(),
        updated_at: new Date().toISOString(),
        updated_by: trial ? "ทดลองฟรี" : "ยังไม่ชำระ",
      },
      { onConflict: "db_key,property_id", ignoreDuplicates: true }
    );
    if (trial) trialUsed = true;
  }
}

/** สถานะแพ็กเกจของทุกสาขาของเจ้าของ (ล็อก / ทดลอง / วันหมดอายุ) */
export async function ownerBranchStatus(owner: any) {
  await ensureBranchSubscriptions(owner).catch(() => undefined);
  const dbKey = normalizeDbKey(owner?.data_db);
  const db = service(dbKey);
  const main = service(MAIN_DB_KEY);
  if (!db || !main) return [];
  const { data: props } = await db.from("properties").select("*").eq("owner_id", owner.id).order("id");
  const { data: subs } = await main.from("plan_subscriptions").select("*").eq("db_key", dbKey);
  return (props || []).map((p: any) => {
    const s = (subs || []).find((x: any) => String(x.property_id) === String(p.id));
    const st = branchLockState(s || null);
    return {
      id: String(p.id),
      name: String(p.name || ""),
      plan: String(p.plan || "pro").toLowerCase(),
      period: s?.period || null,
      expiresAt: s?.expires_at || null,
      locked: st.locked,
      trial: st.trial,
    };
  });
}

/** ตั้งแพ็กเกจของสาขา (ซื้อสำเร็จ / dev ตั้งให้) — อัปเดตทั้งฐานสาขาและตาราง subscription */
export async function setBranchPlan(args: {
  dbKey: string;
  propertyId: string;
  accountId?: string | null;
  plan: PaidPlan;
  period?: string | null;
  expiresAt?: Date | null;
  by: string;
}): Promise<string | null> {
  const db = service(normalizeDbKey(args.dbKey));
  const main = service(MAIN_DB_KEY);
  if (!db || !main) return "ไม่มี service key ของฐาน";
  const { error: e1 } = await db.from("properties").update({ plan: args.plan }).eq("id", args.propertyId);
  if (e1) return e1.message;
  const { error: e2 } = await main.from("plan_subscriptions").upsert(
    {
      db_key: normalizeDbKey(args.dbKey),
      property_id: args.propertyId,
      account_id: args.accountId || null,
      plan: args.plan,
      period: args.period || null,
      expires_at: args.expiresAt ? args.expiresAt.toISOString() : null,
      updated_at: new Date().toISOString(),
      updated_by: args.by,
    },
    { onConflict: "db_key,property_id" }
  );
  if (e2) {
    return /plan_subscriptions/.test(e2.message)
      ? "ฐานหลักยังไม่มีตารางแพ็กเกจ — รัน docs/supabase_plan_billing.sql ในฐานหลัก (main) ก่อน"
      : e2.message;
  }
  return null;
}
