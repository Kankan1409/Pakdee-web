// ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น — เข้าสู่ระบบ / สมัครบัญชี
// เดิมเบราว์เซอร์ดึง user_profiles ทุกแถว (รวมรหัสผ่านของทุกคน) มาเทียบเอง — ย้ายมาตรวจที่นี่ เบราว์เซอร์ไม่ต้องอ่านตารางนี้อีก
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, isReleasedDb, listDatabases, MAIN_DB_KEY, serviceKeyFor } from "@/lib/db-registry";
import { hashPassword, isHashedPassword, passwordMatches } from "@/lib/password";
import { buildSessionForAccount } from "@/lib/session-builder";
import { parseStaffTags } from "@/lib/staff";

export interface AccountResult {
  status: number;
  session?: Record<string, unknown>;
  error?: string;
}

const fail = (error: string, status = 400): AccountResult => ({ status, error });
const cleanPhone = (v: unknown) => String(v || "").replace(/[-\s]/g, "").trim();
const cleanEmail = (v: unknown) => String(v || "").trim().toLowerCase();
const DB_DOWN = "เชื่อมต่อฐานข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";

function accountsDb() {
  const url = getDbConfig(MAIN_DB_KEY).url;
  const key = serviceKeyFor(MAIN_DB_KEY);
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function loginAccount(identifier: unknown, password: unknown): Promise<AccountResult> {
  const email = cleanEmail(identifier);
  const phone = cleanPhone(identifier);
  const pass = String(password || "");
  if (!email || !pass) return fail("กรุณากรอกเบอร์โทรศัพท์หรืออีเมล และรหัสผ่าน");

  const main = accountsDb();
  if (!main) return fail(DB_DOWN, 503);
  const { data: accounts, error } = await main.from("user_profiles").select("*");
  if (error || !Array.isArray(accounts)) return fail(DB_DOWN, 503);

  const account = accounts.find(
    (row: any) => (phone.length >= 9 && cleanPhone(row.phone) === phone) || cleanEmail(row.email) === email
  );
  if (!account) {
    return fail("ไม่พบบัญชีเบอร์โทรศัพท์หรืออีเมลนี้ในฐานข้อมูล กรุณาตรวจสอบข้อมูล หรือสมัครสมาชิกก่อนเข้าสู่ระบบ", 401);
  }
  if (isReleasedDb(account.data_db)) return fail("บัญชีนี้ถูกปิดและล้างข้อมูลแล้ว กรุณาติดต่อผู้ดูแลระบบ", 403);
  if (account.is_active !== true || !["owner", "manager"].includes(account.role)) {
    return fail("บัญชีนี้ยังไม่เปิดใช้งานหรือไม่มีสิทธิ์เข้าใช้งาน กรุณาติดต่อผู้ดูแลระบบ", 403);
  }
  const tags = parseStaffTags(account.assigned_branch_ids);
  if (!tags.password) return fail("บัญชีนี้ยังไม่มีรหัสผ่านในฐานข้อมูล กรุณาติดต่อผู้ดูแลระบบ", 403);
  if (!passwordMatches(tags.password, pass)) {
    return fail("รหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบรหัสผ่านของคุณอีกครั้ง", 401);
  }
  // ผู้ดูแล: เจ้าของถูกปิดบัญชี = ผู้ดูแลเข้าไม่ได้ด้วย
  if (account.role === "manager") {
    const owner = accounts.find((u: any) => String(u.id) === tags.ownerId);
    if (!owner) return fail("ไม่พบบัญชีเจ้าของหอของบัญชีนี้ กรุณาติดต่อเจ้าของหอ", 403);
    if (owner.is_active !== true || isReleasedDb(owner.data_db)) {
      return fail("บัญชีเจ้าของหอถูกปิดใช้งาน ผู้ดูแลจึงเข้าใช้งานไม่ได้ กรุณาติดต่อเจ้าของหอ", 403);
    }
  }
  const built = buildSessionForAccount(account, accounts);
  if (!built.session) return fail(built.error || "เข้าสู่ระบบไม่สำเร็จ", 403);

  // บัญชีเดิมที่ยังเก็บรหัสเป็นข้อความตรง ๆ → เข้ารหัสให้ตอนนี้ (ทำไม่สำเร็จก็ยังเข้าได้ ครั้งหน้าลองใหม่)
  if (!isHashedPassword(tags.password)) {
    const next = (account.assigned_branch_ids as unknown[]).map((t) =>
      String(t).startsWith("pwd:") ? `pwd:${hashPassword(pass)}` : t
    );
    const { error: upErr } = await main.from("user_profiles").update({ assigned_branch_ids: next }).eq("id", account.id);
    if (upErr) console.warn("[accounts] เข้ารหัสรหัสผ่านเดิมไม่สำเร็จ:", upErr.message);
  }
  return { status: 200, session: built.session };
}

export async function registerAccount(input: {
  fullName?: unknown;
  phone?: unknown;
  email?: unknown;
  password?: unknown;
}): Promise<AccountResult> {
  const fullName = String(input.fullName || "").trim();
  const phone = cleanPhone(input.phone);
  const email = cleanEmail(input.email);
  const password = String(input.password || "");
  if (!fullName) return fail("กรุณากรอกชื่อ-นามสกุลผู้ใช้งาน");
  if (!/^\d{9,10}$/.test(phone)) return fail("กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (9-10 หลัก)");
  if (password.length < 6) return fail("รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร");

  const main = accountsDb();
  if (!main) return fail(DB_DOWN, 503);
  const { data: accounts, error } = await main.from("user_profiles").select("*");
  if (error || !Array.isArray(accounts)) return fail(DB_DOWN, 503);

  if (accounts.some((row: any) => cleanPhone(row.phone) === phone)) {
    return fail("เบอร์โทรศัพท์นี้ถูกใช้งานในระบบแล้ว กรุณาเข้าสู่ระบบด้วยเบอร์นี้ หรือใช้เบอร์โทรศัพท์อื่น", 409);
  }
  if (email && accounts.some((row: any) => cleanEmail(row.email) === email)) {
    return fail("อีเมลนี้ถูกใช้งานในระบบแล้ว กรุณาเข้าสู่ระบบหรือใช้อีเมลอื่น", 409);
  }

  // ลูกค้าใหม่ 1 คน = ฐานข้อมูลของตัวเอง 1 ฐาน: ได้ฐานแรก (ตามลำดับใน .env, main ก่อน) ที่ยังไม่มีบัญชีใช้
  // ไม่มีฐานว่างเหลือ → สมัครไม่ได้ (ผู้ดูแลต้องสร้างฐานใหม่ + เพิ่มใน .env ก่อน)
  // ตั้งค่าไว้ฐานเดียว (ไม่มี NEXT_PUBLIC_EXTRA_DATABASES) = ทุกบัญชีใช้ main เหมือนเดิม
  const dbKeys = listDatabases().map((d) => d.key);
  let assignedDb: string | undefined = MAIN_DB_KEY;
  if (dbKeys.length > 1) {
    const used = new Set(accounts.map((u: any) => String(u.data_db || MAIN_DB_KEY)));
    assignedDb = dbKeys.find((k) => !used.has(k));
    if (!assignedDb) {
      return fail("ขณะนี้ยังไม่มีพื้นที่ฐานข้อมูลว่างสำหรับบัญชีใหม่ กรุณาติดต่อผู้ดูแลระบบ PAKDEE เพื่อเปิดใช้งานบัญชี", 409);
    }
  }

  const nums = accounts.map((u: any) => parseInt(String(u.id || "").match(/^U(\d+)$/i)?.[1] || "0", 10));
  const row = {
    id: `U${String(Math.max(0, ...nums) + 1).padStart(4, "0")}`,
    full_name: fullName,
    phone,
    email: email || `${phone}@pakdee.com`,
    role: "owner",
    is_active: true,
    assigned_branch_ids: ["all", `pwd:${hashPassword(password)}`],
    data_db: assignedDb === MAIN_DB_KEY ? null : assignedDb,
  };
  const { error: insErr } = await main.from("user_profiles").insert(row);
  if (insErr) {
    console.error("[accounts] บันทึกบัญชีใหม่ไม่สำเร็จ:", insErr.message);
    return fail("ไม่สามารถบันทึกบัญชีลงฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง", 500);
  }
  return { status: 200, session: buildSessionForAccount(row, [row]).session };
}
