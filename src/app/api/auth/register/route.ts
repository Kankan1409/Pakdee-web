import { NextRequest, NextResponse } from "next/server";
import { registerAccount } from "@/lib/accounts-server";

export const runtime = "nodejs";

/** สมัครบัญชีเจ้าของหอ — ตรวจเบอร์/อีเมลซ้ำและเข้ารหัสรหัสผ่านที่เซิร์ฟเวอร์ (บทบาทเป็นเจ้าของเสมอ ไม่รับจากเบราว์เซอร์) */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const r = await registerAccount(body || {});
  return NextResponse.json(
    { ok: Boolean(r.session), session: r.session, error: r.error },
    { status: r.status, headers: { "Cache-Control": "no-store" } }
  );
}
