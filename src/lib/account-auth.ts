// ใช้ในเบราว์เซอร์ — กุญแจเข้าใช้งานของบัญชีที่ล็อกอินอยู่ (ไม่เก็บรหัสผ่านในเครื่อง — 2026-12-24)
// กุญแจออกโดยเซิร์ฟเวอร์ตอนเข้าสู่ระบบ หมดอายุเอง และถูกยกเลิกเมื่อออกจากระบบ/เปลี่ยนรหัส (src/lib/account-session.ts)
const SESSION_KEY = "pakdee_auth_session_v1";
const TOKEN_KEY = "pakdee_session_token";
/** ของเดิมที่เคยเก็บรหัสผ่านตรง ๆ — ลบทิ้งทุกครั้งที่เจอ */
const OLD_KEYS = ["pakdee_user_password", "pakdee_session_id"];

export function getSessionToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setSessionToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {}
}

export function clearSessionToken(): void {
  try {
    [TOKEN_KEY, ...OLD_KEYS].forEach((key) => localStorage.removeItem(key));
  } catch {}
}

export function removeStoredPassword(): void {
  try {
    OLD_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {}
}

/** รหัสบัญชีที่ล็อกอินอยู่ในเบราว์เซอร์นี้ (แท็บอื่นอาจเปลี่ยนบัญชีไปแล้ว) */
export function storedAccountId(): string {
  try {
    return String(JSON.parse(localStorage.getItem(SESSION_KEY) || "null")?.id || "");
  } catch {
    return "";
  }
}

/** แนบบัญชีที่ล็อกอินอยู่ไปกับคำขอ /api/... ให้เซิร์ฟเวอร์ตรวจสิทธิ์ · ยังไม่ล็อกอิน = {} */
export function accountAuthHeader(): Record<string, string> {
  const id = storedAccountId();
  const token = getSessionToken();
  if (!id || !token) return {};
  const bytes = new TextEncoder().encode(`${id}:${token}`);
  return { Authorization: `Basic ${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))}` };
}

/** เหมือน accountAuthHeader แต่ยังไม่ล็อกอิน = error */
export function requireAccountAuthHeader(message = "กรุณาเข้าสู่ระบบใหม่"): Record<string, string> {
  const header = accountAuthHeader();
  if (!header.Authorization) throw new Error(message);
  return header;
}

export interface SessionReply {
  ok?: boolean;
  /** false = บัญชีนี้เข้าจากเครื่องอื่นแล้ว */
  active?: boolean;
  /** กุญแจใหม่ (ของเดิมใกล้หมดอายุ) */
  token?: string;
  session?: any;
  valid?: boolean;
  error?: string;
}

/** เรียก /api/session · null = ติดต่อเซิร์ฟเวอร์ไม่ได้ */
export async function sessionRequest(action: "check" | "restore" | "verify" | "logout", body: Record<string, unknown> = {}): Promise<SessionReply | null> {
  try {
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { ...accountAuthHeader(), "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...body }),
      cache: "no-store",
      keepalive: action === "logout",
    });
    if (res.status >= 500) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

/** ยืนยันรหัสผ่านก่อนทำเรื่องสำคัญ (ลบสาขา / แก้มิเตอร์) — ตรวจที่เซิร์ฟเวอร์ · null = รหัสถูก */
export async function passwordProblem(password: string): Promise<string | null> {
  const r = await sessionRequest("verify", { password });
  if (!r) return "ตรวจรหัสผ่านไม่ได้ กรุณาเช็คอินเทอร์เน็ตแล้วลองใหม่";
  if (!r.ok) return r.error || "กรุณาเข้าสู่ระบบใหม่";
  return r.valid ? null : "รหัสผ่านไม่ถูกต้อง";
}

/** ออกจากระบบ: ยกเลิกกุญแจที่เซิร์ฟเวอร์ แล้วลบออกจากเครื่อง */
export function endAccountSession(): void {
  if (accountAuthHeader().Authorization) void sessionRequest("logout");
  clearSessionToken();
}
