// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, MAIN_DB_KEY, serviceKeyFor } from "@/lib/db-registry";

/**
 * ค่าตั้งของทั้งระบบ (ใช้ร่วมกันทุกบัญชี ทุกฐาน) เก็บในฐานหลัก ตาราง public.system_settings
 * (docs/supabase_system_settings.sql) — ตั้งจากหน้าผู้ดูแลระบบ /developer
 * เช่น slip2go_secret_key = คีย์ Slip2Go กลาง (ไม่มีในฐาน → ใช้ SLIP2GO_SECRET_KEY ใน .env)
 */

export const SLIP2GO_SETTING_KEY = "slip2go_secret_key";

const CACHE_MS = 60_000;
const cache: Map<string, { value: string; at: number }> =
  (globalThis as any).__pakdeeSystemSettings || ((globalThis as any).__pakdeeSystemSettings = new Map());

function mainServiceClient() {
  const url = getDbConfig(MAIN_DB_KEY).url;
  const key = serviceKeyFor(MAIN_DB_KEY);
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** อ่านค่า (แคช 1 นาที) — ตารางยังไม่มี / อ่านไม่ได้ = "" */
export async function getSystemSetting(name: string): Promise<string> {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let value = "";
  try {
    const db = mainServiceClient();
    if (db) {
      const { data } = await db.from("system_settings").select("value").eq("key", name).maybeSingle();
      value = String(data?.value || "").trim();
    }
  } catch {
    value = "";
  }
  cache.set(name, { value, at: Date.now() });
  return value;
}

/** บันทึกค่า ("" = ลบ) — คืนข้อความ error ถ้าไม่สำเร็จ */
export async function setSystemSetting(name: string, value: string): Promise<string | null> {
  const db = mainServiceClient();
  if (!db) return "ไม่มี service key ของฐานหลัก";
  const v = value.trim();
  const { error } = v
    ? await db.from("system_settings").upsert({ key: name, value: v, updated_at: new Date().toISOString() }, { onConflict: "key" })
    : await db.from("system_settings").delete().eq("key", name);
  cache.delete(name);
  if (error) {
    return /system_settings/.test(error.message)
      ? "ฐานหลักยังไม่มีตาราง system_settings — รัน docs/supabase_system_settings.sql ในฐานหลัก (main) ก่อน"
      : error.message;
  }
  return null;
}

/** คีย์ Slip2Go ที่ใช้จริง: ค่าที่ตั้งในหน้าผู้ดูแล → SLIP2GO_SECRET_KEY ใน .env */
export async function resolveSlip2goKey(): Promise<{ key: string; source: "db" | "env" | "none" }> {
  const fromDb = await getSystemSetting(SLIP2GO_SETTING_KEY);
  if (fromDb) return { key: fromDb, source: "db" };
  const fromEnv = (process.env.SLIP2GO_SECRET_KEY || "").trim();
  if (fromEnv) return { key: fromEnv, source: "env" };
  return { key: "", source: "none" };
}
