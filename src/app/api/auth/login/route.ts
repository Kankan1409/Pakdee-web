import { NextRequest, NextResponse } from "next/server";
import { loginAccount } from "@/lib/accounts-server";

export const runtime = "nodejs";

/** เข้าสู่ระบบ — ตรวจรหัสผ่านที่เซิร์ฟเวอร์ ตอบกลับเฉพาะข้อมูลของบัญชีนี้ + กุญแจเข้าใช้งานชั่วคราว (ไม่มีรหัสผ่าน) */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const r = await loginAccount(body?.identifier, body?.password, req.headers.get("user-agent") || "");
  if (!r.session) await new Promise((res) => setTimeout(res, 500)); // หน่วงการเดารหัส
  return NextResponse.json(
    { ok: Boolean(r.session), session: r.session, token: r.token, error: r.error },
    { status: r.status, headers: { "Cache-Control": "no-store" } }
  );
}
