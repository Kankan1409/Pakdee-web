import { NextRequest, NextResponse } from "next/server";
import { isReleasedDb, MAIN_DB_KEY } from "@/lib/db-registry";
import { IMPERSONATION_PREFIX, verifyImpersonationToken } from "@/lib/impersonation";
import { parseStaffTags } from "@/lib/staff";
import { service } from "@/lib/billing";
import { endSession, isCurrentSession, readBasicAuth, readSessionToken, renewToken } from "@/lib/account-session";
import { restoreAccount } from "@/lib/accounts-server";
import { passwordMatches } from "@/lib/password";

export const runtime = "nodejs";

/**
 * กุญแจเข้าใช้งานของเบราว์เซอร์ (src/lib/account-session.ts) — ออกให้ตอนเข้าสู่ระบบที่ /api/auth/login
 * 1 บัญชี = เข้าใช้งานได้ทีละ 1 เครื่อง (ผู้ใช้ขอ 2026-12-22) — ตาราง user_sessions (docs/supabase_user_sessions.sql)
 * - check   : เบราว์เซอร์เช็กทุก 15 วินาที · active:false = เข้าจากเครื่องอื่นแล้ว · ใกล้หมดอายุ = ได้กุญแจใหม่
 * - restore : รีเฟรชหน้า → ข้อมูลบัญชีล่าสุด
 * - verify  : ยืนยันรหัสผ่านก่อนทำเรื่องสำคัญ
 * - logout  : ยกเลิกกุญแจนี้
 */
export async function POST(req: NextRequest) {
  const json = (body: Record<string, unknown>, status = 200) =>
    NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
  const fail = (error = "กรุณาเข้าสู่ระบบใหม่", status = 401) => json({ ok: false, error }, status);

  const auth = readBasicAuth(req);
  if (!auth) return fail();
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "check");

  // dev เข้าบัญชีแทน: ไม่ยุ่งกับเครื่องของลูกค้า และไม่รู้รหัสลูกค้า (ยืนยันแล้วตอนใส่รหัส dev)
  if (auth.secret.startsWith(IMPERSONATION_PREFIX)) {
    return verifyImpersonationToken(auth.secret)?.accountId === auth.userId ? json({ ok: true, active: true, valid: true }) : fail();
  }

  const main = service(MAIN_DB_KEY);
  if (!main) return fail("ระบบยังไม่พร้อม", 503);
  const { data: user, error } = await main.from("user_profiles").select("*").eq("id", auth.userId).maybeSingle();
  if (error) return fail("เชื่อมต่อฐานข้อมูลไม่สำเร็จ", 503);
  if (!user || isReleasedDb(user.data_db) || user.is_active !== true) return fail();
  const stored = parseStaffTags(user.assigned_branch_ids).password;
  const token = readSessionToken(String(user.id), stored, auth.secret);
  if (!token) return fail();

  if (action === "logout") {
    await endSession(main, token);
    return json({ ok: true });
  }
  if (!(await isCurrentSession(main, token))) return json({ ok: true, active: false });

  if (action === "verify") {
    const valid = passwordMatches(stored, String(body?.password || ""));
    if (!valid) await new Promise((r) => setTimeout(r, 500)); // หน่วงการเดารหัส
    return json({ ok: true, active: true, valid });
  }
  const renewed = renewToken(token, stored) || undefined;
  if (action === "restore") {
    const r = await restoreAccount(String(user.id));
    return r.session ? json({ ok: true, active: true, session: r.session, token: renewed }) : fail(r.error, r.status);
  }
  return json({ ok: true, active: true, token: renewed });
}
