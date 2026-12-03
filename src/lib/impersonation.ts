// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — dev เข้าบัญชีลูกค้าแทน (หน้าผู้ดูแลระบบ → "เข้าบัญชีนี้")
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * กุญแจชั่วคราว (ไม่ใช้/ไม่เปิดเผยรหัสผ่านจริงของลูกค้า):
 *   "imp:" + base64url(JSON {u: บัญชี, d: ชื่อ dev, e: หมดอายุ}) + "." + HMAC-SHA256
 * เบราว์เซอร์เก็บแทนรหัสผ่าน (pakdee_user_password) แล้วส่งไปกับ Basic auth ของ API เดิม
 * กุญแจลงนามด้วย IMPERSONATION_SECRET (ไม่มี = สร้างจาก service key ของฐานหลัก) · อายุ 8 ชั่วโมง
 */

export const IMPERSONATION_PREFIX = "imp:";
const TTL_MS = 8 * 60 * 60 * 1000;

function secret(): string {
  const own = (process.env.IMPERSONATION_SECRET || "").trim();
  if (own.length >= 16) return own;
  const base = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!base) return "";
  return createHash("sha256").update(`pakdee-impersonation:${base}`).digest("hex");
}

const b64url = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const sign = (payload: string, key: string) => createHmac("sha256", key).update(payload).digest("base64url");

export function createImpersonationToken(accountId: string, devName: string): { token: string; expiresAt: number } | null {
  const key = secret();
  if (!key) return null;
  const expiresAt = Date.now() + TTL_MS;
  const payload = b64url(JSON.stringify({ u: accountId, d: devName, e: expiresAt }));
  return { token: `${IMPERSONATION_PREFIX}${payload}.${sign(payload, key)}`, expiresAt };
}

/** ตรวจกุญแจ — ถูกต้อง + ยังไม่หมดอายุ = { accountId, devName } */
export function verifyImpersonationToken(token: unknown): { accountId: string; devName: string; expiresAt: number } | null {
  const raw = String(token || "");
  if (!raw.startsWith(IMPERSONATION_PREFIX)) return null;
  const key = secret();
  if (!key) return null;
  const [payload, mac] = raw.slice(IMPERSONATION_PREFIX.length).split(".");
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload, key));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data?.u || !data?.d || typeof data.e !== "number" || data.e < Date.now()) return null;
    return { accountId: String(data.u), devName: String(data.d), expiresAt: data.e };
  } catch {
    return null;
  }
}

/**
 * รหัสที่เบราว์เซอร์ส่งมา (Basic auth) ใช้ได้กับบัญชีนี้ไหม:
 * รหัสผ่านจริง (แท็ก pwd:) หรือ กุญแจ dev ที่ออกให้บัญชีนี้
 */
export function accountSecretMatches(accountId: string, storedPassword: string, given: string): boolean {
  if (given.startsWith(IMPERSONATION_PREFIX)) {
    const v = verifyImpersonationToken(given);
    return Boolean(v && v.accountId === String(accountId));
  }
  const a = Buffer.from(given);
  const b = Buffer.from(storedPassword || "");
  return Boolean(storedPassword) && a.length === b.length && timingSafeEqual(a, b);
}
