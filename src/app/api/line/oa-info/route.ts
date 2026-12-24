import { NextRequest, NextResponse } from "next/server";
import { DatabaseService } from "@/lib/database.service";
import { branchLineToken } from "@/lib/line/branch-line-config";
import { dbKeyFromRequest, runWithDb } from "@/lib/db-context-server";
import { authorizeSlipRequest, SlipError } from "@/lib/payment-slips-server";

export const runtime = "nodejs";

/**
 * LINE ID / ชื่อ / รูป ของ LINE OA ที่สาขานี้ใช้ — สำหรับหน้า "ตั้งค่าหอพักสาขานี้" แท็บ LINE OA
 * (ให้เจ้าของหอเอา QR / LINE ID ไปให้ผู้เช่าเพิ่มเพื่อน) — ถาม LINE ฝั่งเซิร์ฟเวอร์ เพราะ token เป็นความลับ
 * ตอบเฉพาะข้อมูลสาธารณะของ OA (ใครเพิ่มเพื่อนก็เห็นอยู่แล้ว) ไม่ส่ง token กลับ
 */
const cache = new Map<string, { at: number; data: any }>();
const TTL_MS = 10 * 60 * 1000;

export async function GET(req: NextRequest) {
  const propertyId = (req.nextUrl.searchParams.get("propertyId") || "").trim();
  if (!propertyId) return NextResponse.json({ connected: false });
  const db = dbKeyFromRequest(req);
  try {
    await runWithDb(db, () => authorizeSlipRequest(req, propertyId));
  } catch (e: any) {
    const status = e instanceof SlipError ? e.status : 500;
    return NextResponse.json({ connected: false, error: e?.message || "ตรวจสอบสิทธิ์ไม่สำเร็จ" }, { status });
  }
  const key = `${db}:${propertyId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS && !req.nextUrl.searchParams.has("refresh")) {
    return NextResponse.json(hit.data);
  }
  try {
    const data = await runWithDb(db, async () => {
      await DatabaseService.initCoreOnly();
      const property = await DatabaseService.getProperty(propertyId);
      if (!property) return { connected: false };
      const settings = await DatabaseService.getBranchSettings(property, propertyId);
      const token = branchLineToken(settings).trim();
      if (!token) return { connected: false };
      const res = await fetch("https://api.line.me/v2/bot/info", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!res.ok) return { connected: false, error: `LINE ตอบกลับ ${res.status} (token อาจหมดอายุ/ไม่ถูกต้อง)` };
      const info = await res.json();
      const lineId: string = info.premiumId ? `@${String(info.premiumId).replace(/^@/, "")}` : String(info.basicId || "");
      return {
        connected: Boolean(lineId),
        lineId,
        basicId: String(info.basicId || ""),
        displayName: String(info.displayName || ""),
        pictureUrl: String(info.pictureUrl || ""),
        addFriendUrl: lineId ? `https://line.me/R/ti/p/${encodeURIComponent(lineId)}` : "",
      };
    });
    cache.set(key, { at: Date.now(), data });
    return NextResponse.json(data);
  } catch (e: any) {
    console.warn("[LINE oa-info] error:", e?.message);
    return NextResponse.json({ connected: false, error: "ดึงข้อมูล LINE OA ไม่สำเร็จ" });
  }
}
