import { NextRequest, NextResponse } from "next/server";
import { paySlipLink, viewSlipLink } from "@/lib/slip-link";

export const runtime = "nodejs";

/**
 * หน้าส่งสลิปในมือถือ (/pay-slip/<รหัส>) — ไม่ต้องล็อกอิน ใช้รหัสในลิงก์ที่เซิร์ฟเวอร์เซ็นไว้ (src/lib/slip-link.ts)
 *   get : แพ็กเกจ + ยอด + ผล · pay : ส่งรูปสลิป
 */
const noStore = { "Cache-Control": "no-store" };
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: noStore });
// รูป 5MB แปลงเป็นข้อความแล้วใหญ่ขึ้นราว 1.37 เท่า
const MAX_BODY = 7.5 * 1024 * 1024;

export async function POST(req: NextRequest) {
  if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return fail("รูปสลิปใหญ่เกิน 5MB", 413);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === "pay") {
      const m = String(body.image || "").match(/^data:image\/[a-z]+;base64,(.+)$/i);
      if (!m) return fail("ไฟล์ที่เลือกไม่ใช่รูปภาพที่รองรับ (JPG / PNG)");
      const r = await paySlipLink(body.token, Buffer.from(m[1], "base64"));
      return r.ok ? NextResponse.json(r, { headers: noStore }) : fail(r.error, r.status);
    }
    const r = await viewSlipLink(body.token);
    return r.ok ? NextResponse.json(r, { headers: noStore }) : fail(r.error, r.status);
  } catch (e: any) {
    console.error("[SLIP-LINK]", e?.message || e);
    return fail("เกิดข้อผิดพลาด กรุณาลองใหม่", 500);
  }
}
