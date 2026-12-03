// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — ซื้อแพ็กเกจต่อสาขา (PRO / ELITE รายเดือน / รายปี)
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, MAIN_DB_KEY, normalizeDbKey, serviceKeyFor } from "@/lib/db-registry";
import { getSystemSetting, setSystemSetting } from "@/lib/system-settings";

/**
 * - ราคา + พร้อมเพย์รับเงินของบริษัท: system_settings "billing_config" (ตั้งในหน้าผู้ดูแลระบบ)
 * - แพ็กเกจที่ใช้จริง = properties.plan ในฐานของสาขา (โค้ดเดิมอ่านจากตรงนี้)
 * - วันหมดอายุ + ประวัติชำระ = plan_subscriptions / plan_payments ในฐานหลัก (docs/supabase_plan_billing.sql)
 * - หมดอายุ → ลดเป็น STARTER เอง (applyExpiredPlans) ข้อมูลไม่หาย · สาขาที่ไม่มีแถว subscription = ไม่หมดอายุ (ของเดิม / dev ตั้งให้)
 */

export type PaidPlan = "pro" | "elite";
export type Period = "monthly" | "yearly";

export interface BillingConfig {
  promptpayNumber: string;
  promptpayName: string;
  prices: Record<PaidPlan, Record<Period, number>>;
}

export const BILLING_SETTING_KEY = "billing_config";
const EMPTY: BillingConfig = {
  promptpayNumber: "",
  promptpayName: "",
  prices: { pro: { monthly: 0, yearly: 0 }, elite: { monthly: 0, yearly: 0 } },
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

export async function getBillingConfig(): Promise<BillingConfig> {
  const raw = await getSystemSetting(BILLING_SETTING_KEY);
  try {
    const c = raw ? JSON.parse(raw) : {};
    return {
      promptpayNumber: String(c.promptpayNumber || "").replace(/\D/g, ""),
      promptpayName: String(c.promptpayName || ""),
      prices: {
        pro: { monthly: num(c.prices?.pro?.monthly), yearly: num(c.prices?.pro?.yearly) },
        elite: { monthly: num(c.prices?.elite?.monthly), yearly: num(c.prices?.elite?.yearly) },
      },
    };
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
    prices: {
      pro: { monthly: num(input?.prices?.pro?.monthly), yearly: num(input?.prices?.pro?.yearly) },
      elite: { monthly: num(input?.prices?.elite?.monthly), yearly: num(input?.prices?.elite?.yearly) },
    },
  };
  return setSystemSetting(BILLING_SETTING_KEY, JSON.stringify(cfg));
}

/** วันหมดอายุใหม่: ต่อจากของเดิมถ้าแพ็กเกจเดิม + ยังไม่หมด · ไม่งั้นเริ่มนับจากวันนี้ */
export function nextExpiry(period: Period, current?: { plan?: string; expires_at?: string | null } | null, plan?: string): Date {
  const now = Date.now();
  const curEnd = current?.expires_at ? new Date(current.expires_at).getTime() : 0;
  const start = new Date(current?.plan === plan && curEnd > now ? curEnd : now);
  if (period === "yearly") start.setFullYear(start.getFullYear() + 1);
  else start.setMonth(start.getMonth() + 1);
  return start;
}

/** แพ็กเกจที่หมดอายุแล้ว → ลดเป็น STARTER (ฐานสาขา + ตาราง subscription) */
export async function applyExpiredPlans(): Promise<number> {
  const main = service(MAIN_DB_KEY);
  if (!main) return 0;
  const { data, error } = await main
    .from("plan_subscriptions")
    .select("*")
    .neq("plan", "starter")
    .not("expires_at", "is", null)
    .lt("expires_at", new Date().toISOString());
  if (error || !data?.length) return 0;
  let n = 0;
  for (const s of data) {
    const db = service(normalizeDbKey(s.db_key));
    if (!db) continue;
    const { error: e1 } = await db.from("properties").update({ plan: "starter" }).eq("id", s.property_id);
    if (e1) continue;
    await main
      .from("plan_subscriptions")
      .update({ plan: "starter", updated_at: new Date().toISOString(), updated_by: "หมดอายุ" })
      .eq("db_key", s.db_key)
      .eq("property_id", s.property_id);
    n++;
  }
  return n;
}

/** ตั้งแพ็กเกจของสาขา (ซื้อสำเร็จ / dev ตั้งให้) — อัปเดตทั้งฐานสาขาและตาราง subscription */
export async function setBranchPlan(args: {
  dbKey: string;
  propertyId: string;
  accountId?: string | null;
  plan: "starter" | PaidPlan;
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
