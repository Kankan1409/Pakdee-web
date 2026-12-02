// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, listDatabases, MAIN_DB_KEY, normalizeDbKey, serviceKeyFor } from "@/lib/db-registry";

/**
 * บัญชีที่ถูก "ปิดบัญชี" ในหน้าผู้ดูแลระบบ (/developer) → หยุด LINE OA ของบัญชีนั้นทั้งหมด
 * (บอทไม่ตอบ ไม่ส่งบิล/ใบเสร็จ/แจ้งเตือน/ประกาศ) — ข้อมูลไม่ถูกลบ เปิดบัญชีแล้วกลับมาทำงานเอง
 *
 * วิธีตรวจ: รวม Channel Access Token ของทุกสาขาที่เจ้าของเป็นบัญชีที่ปิดอยู่ (ทุกฐาน) แคช 1 นาที
 * src/lib/line/line-client.ts เช็กก่อนยิง LINE API ทุกครั้ง · webhook เช็ก Channel Secret ก่อนประมวลผล
 */

const CACHE_MS = 60_000;
type Suspended = { tokens: Set<string>; secrets: Set<string>; at: number };
const g = globalThis as any;

function serviceClient(dbKey: string) {
  const url = getDbConfig(dbKey).url;
  const key = serviceKeyFor(dbKey);
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function loadSuspended(): Promise<Suspended> {
  const tokens = new Set<string>();
  const secrets = new Set<string>();
  const main = serviceClient(MAIN_DB_KEY);
  if (!main) return { tokens, secrets, at: Date.now() };

  const { data: accounts, error } = await main.from("user_profiles").select("*");
  if (error || !Array.isArray(accounts)) return { tokens, secrets, at: Date.now() };
  const closed = accounts.filter((a: any) => a.is_active !== true);
  if (closed.length === 0) return { tokens, secrets, at: Date.now() };

  for (const cfg of listDatabases()) {
    const ownerIds = closed
      .filter((a: any) => normalizeDbKey(a.data_db) === cfg.key)
      .map((a: any) => String(a.id));
    if (ownerIds.length === 0) continue;
    const db = serviceClient(cfg.key);
    if (!db) continue;
    const { data: props } = await db.from("properties").select("id, owner_id").in("owner_id", ownerIds);
    const propIds = (props || []).map((p: any) => p.id);
    if (propIds.length === 0) continue;
    const { data: settings } = await db
      .from("branch_settings")
      .select("line_channel_access_token, line_channel_secret")
      .in("property_id", propIds);
    for (const s of settings || []) {
      const t = String(s.line_channel_access_token || "").trim();
      const sec = String(s.line_channel_secret || "").trim();
      if (t) tokens.add(t);
      if (sec) secrets.add(sec);
    }
  }
  return { tokens, secrets, at: Date.now() };
}

async function getSuspended(): Promise<Suspended> {
  const hit: Suspended | undefined = g.__pakdeeLineSuspended;
  if (hit && Date.now() - hit.at < CACHE_MS) return hit;
  try {
    const fresh = await loadSuspended();
    g.__pakdeeLineSuspended = fresh;
    return fresh;
  } catch {
    // ตรวจไม่ได้ (เน็ต/ฐานล่ม) = ไม่บล็อก ใช้ค่าล่าสุดถ้ามี
    return hit || { tokens: new Set(), secrets: new Set(), at: 0 };
  }
}

export const LINE_ACCOUNT_SUSPENDED = "บัญชีเจ้าของหอถูกปิดใช้งาน — หยุดส่ง LINE ของบัญชีนี้ (เปิดบัญชีได้ที่หน้าผู้ดูแลระบบ)";

/** OA นี้เป็นของบัญชีที่ถูกปิดหรือไม่ (ดูจาก Channel Access Token) */
export async function isLineTokenSuspended(token: string): Promise<boolean> {
  const t = String(token || "").trim();
  if (!t) return false;
  return (await getSuspended()).tokens.has(t);
}

/** OA นี้เป็นของบัญชีที่ถูกปิดหรือไม่ (ดูจาก Channel Secret — ใช้ใน webhook) */
export async function isLineSecretSuspended(secret: string): Promise<boolean> {
  const s = String(secret || "").trim();
  if (!s) return false;
  return (await getSuspended()).secrets.has(s);
}

/** เรียกหลังเปิด/ปิดบัญชี ให้มีผลทันที (ไม่ต้องรอแคช 1 นาที) */
export function clearLineSuspensionCache() {
  g.__pakdeeLineSuspended = undefined;
}
