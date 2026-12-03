import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, MAIN_DB_KEY, serviceKeyFor } from "@/lib/db-registry";
import { verifyImpersonationToken } from "@/lib/impersonation";
import { buildSessionForAccount } from "@/lib/session-builder";

export const runtime = "nodejs";

/**
 * dev เข้าบัญชีลูกค้าแทน: เบราว์เซอร์ส่งกุญแจชั่วคราวมา (ตอนเปิด/รีเฟรชหน้า) → ได้ข้อมูลเข้าสู่ระบบล่าสุดของบัญชีนั้น
 * กุญแจผิด / หมดอายุ (8 ชม.) / บัญชีถูกลบ = เข้าไม่ได้ · ออกกุญแจได้ที่ /api/dev/line (action "impersonate") เท่านั้น
 */
export async function POST(req: NextRequest) {
  const noStore = { "Cache-Control": "no-store" };
  const body = await req.json().catch(() => ({}));
  const v = verifyImpersonationToken(body.token);
  if (!v) return NextResponse.json({ ok: false, error: "สิทธิ์เข้าบัญชีแทนหมดอายุแล้ว — เข้าใหม่จากหน้าผู้ดูแลระบบ" }, { status: 401, headers: noStore });
  const url = getDbConfig(MAIN_DB_KEY).url;
  const key = serviceKeyFor(MAIN_DB_KEY);
  if (!url || !key) return NextResponse.json({ ok: false, error: "ไม่มี service key ของฐานหลัก" }, { status: 500, headers: noStore });
  const main = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: accounts } = await main.from("user_profiles").select("*");
  const account = (accounts || []).find((a: any) => String(a.id) === v.accountId);
  const built = buildSessionForAccount(account, accounts || [], v.devName);
  if (!built.session) return NextResponse.json({ ok: false, error: built.error }, { status: 404, headers: noStore });
  return NextResponse.json({ ok: true, session: built.session, expiresAt: v.expiresAt }, { headers: noStore });
}
