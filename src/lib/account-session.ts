// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — กุญแจเข้าใช้งานชั่วคราวที่เบราว์เซอร์เก็บแทนรหัสผ่าน
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { IMPERSONATION_PREFIX, verifyImpersonationToken } from "@/lib/impersonation";

/**
 * "ses:" + base64url(JSON {u: บัญชี, s: รหัสเครื่อง, p: ลายนิ้วมือของรหัสผ่านที่เก็บ, e: หมดอายุ}) + "." + HMAC-SHA256
 * ใช้ไม่ได้ทันทีเมื่อ: หมดอายุ · เปลี่ยนรหัสผ่าน (p ไม่ตรง) · ออกจากระบบ หรือเข้าจากเครื่องอื่น (s ไม่ตรงกับ user_sessions)
 * ส่งมากับ Basic auth ช่องเดิมของรหัสผ่าน · API ไม่รับรหัสผ่านตรง ๆ แล้ว (รับเฉพาะตอนเข้าสู่ระบบ / ยืนยันรหัส)
 */
export const SESSION_PREFIX = "ses:";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

interface TokenData {
  u: string;
  s: string;
  p: string;
  e: number;
}

function secret(): string {
  const base = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return base ? createHash("sha256").update(`pakdee-session:${base}`).digest("hex") : "";
}
const sign = (text: string, key: string) => createHmac("sha256", key).update(text).digest("base64url");
const fingerprint = (stored: string, key: string) => sign(`pwd:${stored}`, key).slice(0, 24);
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function createToken(accountId: string, sessionId: string, storedPassword: string): string | null {
  const key = secret();
  if (!key || !storedPassword) return null;
  const data: TokenData = { u: accountId, s: sessionId, p: fingerprint(storedPassword, key), e: Date.now() + SESSION_TTL_MS };
  const payload = Buffer.from(JSON.stringify(data), "utf8").toString("base64url");
  return `${SESSION_PREFIX}${payload}.${sign(payload, key)}`;
}

/** ลายเซ็นถูก + เป็นของบัญชีนี้ + ยังไม่หมดอายุ + รหัสผ่านยังไม่ถูกเปลี่ยน (ยังไม่ได้ดูว่าเครื่องถูกเด้งหรือยัง) */
export function readSessionToken(accountId: string, storedPassword: string, token: string): TokenData | null {
  const key = secret();
  if (!key || !storedPassword || !token.startsWith(SESSION_PREFIX)) return null;
  const [payload, mac] = token.slice(SESSION_PREFIX.length).split(".");
  if (!payload || !mac || !same(mac, sign(payload, key))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TokenData;
    if (data.u !== String(accountId) || !data.s || !(data.e > Date.now())) return null;
    return same(String(data.p), fingerprint(storedPassword, key)) ? data : null;
  } catch {
    return null;
  }
}

/** เข้าสู่ระบบสำเร็จ → เครื่องนี้เป็นเครื่องปัจจุบันของบัญชี (เครื่องเก่าใช้ต่อไม่ได้) + กุญแจให้เบราว์เซอร์ */
export async function startSession(main: any, accountId: string, storedPassword: string, device = ""): Promise<string | null> {
  const sessionId = randomUUID();
  const { error } = await main
    .from("user_sessions")
    .upsert(
      { user_id: accountId, session_id: sessionId, device: device.slice(0, 200), created_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
  if (error) console.warn("[session] บันทึกเครื่องไม่สำเร็จ:", error.message);
  return createToken(accountId, sessionId, storedPassword);
}

/** ยังเป็นเครื่องปัจจุบันไหม · ตารางยังไม่มี / อ่านไม่ได้ = ไม่บังคับ (กุญแจยังมีลายเซ็นและวันหมดอายุคุมอยู่) */
export async function isCurrentSession(main: any, data: Pick<TokenData, "u" | "s">): Promise<boolean> {
  const { data: row, error } = await main.from("user_sessions").select("session_id").eq("user_id", data.u).maybeSingle();
  if (error) return true;
  return row?.session_id === data.s;
}

/** ใช้ไปเกินครึ่งอายุ → ออกกุญแจใหม่ของเครื่องเดิม (คนที่ทำงานต่อเนื่องไม่หลุดกลางคัน) */
export function renewToken(data: TokenData, storedPassword: string): string | null {
  return data.e - Date.now() < SESSION_TTL_MS / 2 ? createToken(data.u, data.s, storedPassword) : null;
}

export async function endSession(main: any, data: Pick<TokenData, "u" | "s">): Promise<void> {
  await main.from("user_sessions").delete().eq("user_id", data.u).eq("session_id", data.s);
}

/** กุญแจที่ส่งมากับคำขอ API ใช้ได้กับบัญชีนี้ไหม: กุญแจเข้าใช้งาน หรือ กุญแจ dev ที่ออกให้บัญชีนี้ */
export async function accountSecretValid(main: any, accountId: string, storedPassword: string, given: string): Promise<boolean> {
  if (given.startsWith(IMPERSONATION_PREFIX)) return verifyImpersonationToken(given)?.accountId === String(accountId);
  const data = readSessionToken(accountId, storedPassword, given);
  return Boolean(data) && isCurrentSession(main, data!);
}

/** แยก Basic auth: รหัสบัญชี + กุญแจ */
export function readBasicAuth(request: Request): { userId: string; secret: string } | null {
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Basic ")) return null;
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const split = decoded.indexOf(":");
  if (split < 1 || split === decoded.length - 1) return null;
  return { userId: decoded.slice(0, split), secret: decoded.slice(split + 1) };
}
