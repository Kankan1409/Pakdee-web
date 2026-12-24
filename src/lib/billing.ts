// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — แพ็กเกจต่อบัญชี (STARTER / PRO / ELITE รายเดือน / รายปี) — เดิมต่อสาขา เปลี่ยน 2026-12-04
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, MAIN_DB_KEY, normalizeDbKey, serviceKeyFor } from "@/lib/db-registry";
import { getSystemSetting, setSystemSetting } from "@/lib/system-settings";
import { accountSubId, bestPlan, branchLimitOf, branchLockState, isAccountSubId, TRIAL_DAYS } from "@/lib/plan-rules";

/**
 * กติกา (ผู้ใช้กำหนด 2026-12-03):
 * - ทุกแพ็กเกจต้องจ่าย (Starter / Pro / Elite · รายเดือน / รายปี)
 * - ทดลองฟรี 30 วัน บัญชีละครั้ง เฉพาะสาขาแรก ระดับ Starter
 * - รายเดือน / รายปี: หมดแล้วใช้ต่อได้อีก 7 วันก่อนล็อก · รายปีหมดสิ้นเดือน (2026-12-24)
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

/** ราคาที่ต้องจ่าย + ตรวจว่าแพ็กเกจรองรับจำนวนสาขาที่มี (STARTER 1 · PRO 3 · ELITE ไม่จำกัด) — ใช้ทั้งแนบสลิปและ QR */
export function planOrder(config: BillingConfig, plan: PaidPlan, period: Period, branchCount: number): { price: number } | { error: string } {
  const price = config.prices[plan]?.[period] || 0;
  if (!(price > 0)) return { error: "ยังไม่ได้ตั้งราคาแพ็กเกจนี้ — กรุณาติดต่อทีมงาน PAKDEE" };
  if (branchCount > branchLimitOf(plan)) {
    return { error: `บัญชีนี้มี ${branchCount} สาขา — แพ็กเกจ ${plan.toUpperCase()} ใช้ได้ ${branchLimitOf(plan)} สาขา เลือกแพ็กเกจที่ใหญ่กว่า` };
  }
  return { price };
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

/** สาขาของเจ้าของหอ (ฐานที่บัญชีใช้) */
export async function ownerBranches(owner: any) {
  const dbKey = normalizeDbKey(owner.data_db);
  const db = service(dbKey);
  if (!db) return [];
  const { data } = await db.from("properties").select("*").eq("owner_id", owner.id).order("id");
  return (data || []).map((p: any) => ({ id: String(p.id), name: String(p.name || ""), plan: String(p.plan || "pro").toLowerCase() }));
}

/** วันเริ่มเก็บเงิน: ตั้งครั้งแรกที่ระบบแพ็กเกจทำงาน — สาขาที่สร้างก่อนหน้านี้ = ของเดิม (ไม่หมดอายุ) */
export async function billingStart(): Promise<string> {
  const v = await getSystemSetting(BILLING_START_KEY);
  if (v) return v;
  const now = new Date().toISOString();
  await setSystemSetting(BILLING_START_KEY, now);
  return now;
}

// กติกาวันหมดอายุอยู่ใน plan-rules.ts (หน้าผู้ดูแลระบบใช้คำนวณวันร่วมกัน)
export { nextExpiry } from "@/lib/plan-rules";

/**
 * หมดอายุแล้ว = ล็อก (ดู branchLockState) — ไม่ลดแพ็กเกจแล้ว (เดิมลดเป็น Starter ฟรี)
 * คงฟังก์ชันไว้ให้จุดที่เรียกอยู่เดิม (instrumentation / API) ไม่ต้องแก้
 */
export async function applyExpiredPlans(): Promise<number> {
  return 0;
}

/**
 * แพ็กเกจต่อบัญชี (ผู้ใช้กำหนด 2026-12-04) — แถว plan_subscriptions ของบัญชีใช้ property_id = "*<รหัสบัญชี>"
 * ไม่มีแถวของบัญชี → สร้างให้ครั้งแรก:
 *   - มีแถวแพ็กเกจต่อสาขาแบบเดิม → ย้ายมาเป็นของบัญชี (แพ็กเกจสูงสุด + วันหมดอายุไกลสุด) แถวเดิมเลิกใช้ (period = "migrated")
 *   - มีสาขาที่สร้างหลังวันเริ่มเก็บเงิน → ทดลองฟรี Starter 30 วัน (บัญชีละครั้ง) / เคยทดลองแล้ว = ล็อกรอชำระ
 *   - มีแต่สาขาของเดิม (ก่อนเริ่มเก็บเงิน) → ไม่สร้าง = ใช้ได้ไม่หมดอายุแบบเดิม
 * ทุกครั้ง: properties.plan ของทุกสาขา = แพ็กเกจของบัญชี (ฟีเจอร์/จำนวนห้อง/ผู้ดูแลที่เช็กต่อสาขายังทำงานเหมือนเดิม)
 */
export async function ensureAccountSubscription(owner: any): Promise<any | null> {
  const dbKey = normalizeDbKey(owner?.data_db);
  const db = service(dbKey);
  const main = service(MAIN_DB_KEY);
  if (!db || !main || !owner?.id) return null;
  const { data: props } = await db.from("properties").select("*").eq("owner_id", owner.id);
  const { data: subs, error } = await main.from("plan_subscriptions").select("*").eq("account_id", owner.id);
  if (error) return null; // ยังไม่ได้รัน SQL
  let acc = (subs || []).find((s: any) => String(s.property_id) === accountSubId(owner.id) && s.db_key === dbKey) || null;

  if (!acc) {
    const propIds = new Set((props || []).map((p: any) => String(p.id)));
    const legacy = (subs || []).filter(
      (s: any) => s.db_key === dbKey && !isAccountSubId(s.property_id) && propIds.has(String(s.property_id)) && s.period !== "migrated"
    );
    let row: Record<string, unknown> | null = null;
    if (legacy.length > 0) {
      const anyNoExpiry = legacy.some((s: any) => !s.expires_at);
      const latest = [...legacy].sort((a: any, b: any) => String(b.expires_at || "").localeCompare(String(a.expires_at || "")))[0];
      row = {
        plan: bestPlan([...legacy.map((s: any) => s.plan), ...(props || []).map((p: any) => p.plan)]),
        period: anyNoExpiry ? "manual" : latest.period,
        expires_at: anyNoExpiry ? null : latest.expires_at,
        updated_by: "ย้ายจากแพ็กเกจต่อสาขา",
      };
    } else {
      const start = await billingStart();
      const fresh = (props || []).some((p: any) => p.created_at && String(p.created_at) >= start);
      if (fresh) {
        const trialUsed = (subs || []).some((s: any) => s.period === "trial" || s.trial_used === true);
        row = {
          plan: "starter",
          period: trialUsed ? "unpaid" : "trial",
          expires_at: new Date(Date.now() + (trialUsed ? 0 : TRIAL_DAYS * 86400_000)).toISOString(),
          updated_by: trialUsed ? "ยังไม่ชำระ" : "ทดลองฟรี",
        };
      }
    }
    if (row) {
      const full = { db_key: dbKey, property_id: accountSubId(owner.id), account_id: owner.id, ...row, updated_at: new Date().toISOString() };
      const { error: insErr } = await main.from("plan_subscriptions").upsert(full, { onConflict: "db_key,property_id", ignoreDuplicates: true });
      if (insErr) {
        console.warn("[BILLING] create account subscription failed:", insErr.message);
        return null;
      }
      if (!insErr && legacy.length > 0) {
        await main
          .from("plan_subscriptions")
          .update({ period: "migrated", expires_at: null, updated_at: new Date().toISOString() })
          .eq("db_key", dbKey)
          .in("property_id", legacy.map((s: any) => String(s.property_id)));
      }
      const { data: again } = await main
        .from("plan_subscriptions")
        .select("*")
        .eq("db_key", dbKey)
        .eq("property_id", accountSubId(owner.id))
        .maybeSingle();
      acc = again || null;
    }
  }

  // ทุกสาขาใช้แพ็กเกจของบัญชี
  const plan = acc?.plan || bestPlan((props || []).map((p: any) => p.plan));
  const mismatch = (props || []).filter((p: any) => String(p.plan || "").toLowerCase() !== plan).map((p: any) => p.id);
  if (acc && mismatch.length) await db.from("properties").update({ plan }).in("id", mismatch);
  return acc;
}

export interface AccountPlanStatus {
  plan: PaidPlan;
  period: string | null;
  expiresAt: string | null;
  locked: boolean;
  trial: boolean;
  /** บัญชีใหม่ที่ยังไม่มีสาขา: มีสิทธิ์ทดลองฟรี แต่ยังไม่เริ่มนับ (เริ่มตอนสร้างสาขาแรก) */
  trialReady: boolean;
  /** หมดอายุแล้วแต่ยังใช้ได้ (ผ่อนผัน 7 วัน) → วันที่จะล็อก */
  graceUntil: string | null;
  updatedBy: string | null;
  branchCount: number;
  /** null = ไม่จำกัด */
  branchLimit: number | null;
}

/** ยังไม่เคยใช้สิทธิ์ทดลองฟรี (เงื่อนไขเดียวกับตอนสร้างแถวใน ensureAccountSubscription) · ตรวจไม่ได้ = false ไม่บอกว่าได้ทดลอง */
async function trialUnused(accountId: string): Promise<boolean> {
  const main = service(MAIN_DB_KEY);
  if (!main) return false;
  const { data, error } = await main.from("plan_subscriptions").select("*").eq("account_id", accountId);
  if (error || !data) return false;
  return !data.some((s: any) => s.period === "trial" || s.trial_used === true);
}

/** สถานะแพ็กเกจของบัญชี + สาขาทั้งหมด (ทุกสาขาล็อก/หมดอายุพร้อมกันตามบัญชี) */
export async function ownerAccountStatus(owner: any): Promise<{ account: AccountPlanStatus; branches: any[] }> {
  const acc = await ensureAccountSubscription(owner).catch(() => null);
  const db = service(normalizeDbKey(owner?.data_db));
  const { data: props } = db ? await db.from("properties").select("*").eq("owner_id", owner.id).order("id") : { data: null };
  const plan = (acc?.plan || bestPlan((props || []).map((p: any) => p.plan))) as PaidPlan;
  const st = branchLockState(acc || null);
  const limit = branchLimitOf(plan);
  const account: AccountPlanStatus = {
    plan,
    period: acc?.period || null,
    expiresAt: acc?.expires_at || null,
    locked: st.locked,
    trial: st.trial,
    trialReady: !acc && props?.length === 0 && (await trialUnused(owner.id)),
    graceUntil: st.graceUntil,
    updatedBy: acc?.updated_by || null,
    branchCount: (props || []).length,
    branchLimit: Number.isFinite(limit) ? limit : null,
  };
  const branches = (props || []).map((p: any) => ({
    id: String(p.id),
    name: String(p.name || ""),
    plan,
    period: account.period,
    expiresAt: account.expiresAt,
    locked: account.locked,
    trial: account.trial,
    graceUntil: account.graceUntil,
  }));
  return { account, branches };
}

/** สถานะแพ็กเกจของทุกสาขาของเจ้าของ (ตามแพ็กเกจของบัญชี) */
export async function ownerBranchStatus(owner: any) {
  return (await ownerAccountStatus(owner)).branches;
}

/** ตั้งแพ็กเกจของบัญชี (ซื้อสำเร็จ / dev ตั้งให้) — ทุกสาขาของบัญชีเปลี่ยนตาม */
export async function setAccountPlan(args: {
  dbKey: string;
  accountId: string;
  plan: PaidPlan;
  period?: string | null;
  expiresAt?: Date | null;
  by: string;
}): Promise<string | null> {
  const dbKey = normalizeDbKey(args.dbKey);
  const db = service(dbKey);
  const main = service(MAIN_DB_KEY);
  if (!db || !main) return "ไม่มี service key ของฐาน";
  if (!args.accountId) return "ไม่พบบัญชีเจ้าของ";
  const { error: e1 } = await db.from("properties").update({ plan: args.plan }).eq("owner_id", args.accountId);
  if (e1) return e1.message;
  const { error: e2 } = await main.from("plan_subscriptions").upsert(
    {
      db_key: dbKey,
      property_id: accountSubId(args.accountId),
      account_id: args.accountId,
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
