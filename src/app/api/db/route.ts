import { NextRequest, NextResponse } from "next/server";
import { withRequestDb } from "@/lib/db-context-server";
import { authorizeSlipRequest, SlipError } from "@/lib/payment-slips-server";
import { syncKeyToRelationalTable } from "@/lib/supabase-relational";

/**
 * บันทึกห้องพักทันทีหลังกด "เพิ่มห้องพัก" (กันรีเฟรชหน้าก่อนข้อมูลขึ้นฐาน)
 * ต้องเป็นบัญชีที่ล็อกอิน + มีสิทธิ์ในทุกสาขาที่ส่งมา + เข้าหน้าผังห้องได้ · รับเฉพาะข้อมูลห้อง
 * (เดิม GET อ่านทั้งฐานได้โดยไม่ล็อกอิน — ไม่มีหน้าไหนใช้ จึงเอาออก 2026-12-24)
 */
async function handlePOST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const key = String(body?.key || "").replace(/^pakdee_(dev|test)_/, "");
    const rooms = body?.value;
    if (key !== "rooms" || !Array.isArray(rooms) || rooms.length === 0) throw new SlipError("คำขอไม่ถูกต้อง");

    const branchIds = [...new Set(rooms.map((r: any) => String(r?.propertyId || "")))];
    for (const id of branchIds) await authorizeSlipRequest(req, id, ["room-grid"]);

    await syncKeyToRelationalTable("rooms", rooms, {});
    return NextResponse.json({ success: true });
  } catch (err: any) {
    const status = err instanceof SlipError ? err.status : 500;
    return NextResponse.json({ success: false, error: err?.message || "บันทึกไม่สำเร็จ" }, { status });
  }
}

// ทำงานกับฐานข้อมูลของบัญชีที่ส่งคำขอมา (header x-pakdee-db)
export const POST = withRequestDb(handlePOST);
