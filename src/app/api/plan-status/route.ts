import { NextRequest, NextResponse } from "next/server";
import { isReleasedDb, MAIN_DB_KEY } from "@/lib/db-registry";
import { accountSecretMatches, IMPERSONATION_PREFIX } from "@/lib/impersonation";
import { parseStaffTags } from "@/lib/staff";
import { ownerAccountStatus, service } from "@/lib/billing";

export const runtime = "nodejs";

/**
 * สถานะแพ็กเกจของสาขา (ล็อก / ทดลองฟรี / วันหมดอายุ) — แอปเรียกตอนเปิดเพื่อล็อกหน้าจอเมื่อหมดอายุ
 * ใช้ได้ทั้งเจ้าของ · ผู้ดูแล (ดูสาขาของเจ้าของ) · dev ที่เข้าบัญชีแทน · ไม่ส่งข้อมูลการเงิน (ราคา/ประวัติจ่าย)
 * ครั้งแรกที่สาขาใหม่ถูกเห็น = ได้ทดลองฟรี 30 วัน (บัญชีละครั้ง) หรือ ล็อกรอชำระ — src/lib/billing.ts
 */
export async function POST(req: NextRequest) {
  const noStore = { "Cache-Control": "no-store" };
  const fail = (error: string, status = 401) => NextResponse.json({ ok: false, error }, { status, headers: noStore });
  const header = req.headers.get("authorization") || "";
  if (!header.startsWith("Basic ")) return fail("กรุณาเข้าสู่ระบบใหม่");
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const split = decoded.indexOf(":");
  if (split < 1) return fail("กรุณาเข้าสู่ระบบใหม่");
  const userId = decoded.slice(0, split);
  const secret = decoded.slice(split + 1);
  const main = service(MAIN_DB_KEY);
  if (!main) return fail("ระบบยังไม่พร้อม", 503);
  const { data: user } = await main.from("user_profiles").select("*").eq("id", userId).maybeSingle();
  if (!user || isReleasedDb(user.data_db)) return fail("กรุณาเข้าสู่ระบบใหม่");
  const tags = parseStaffTags(user.assigned_branch_ids);
  if ((user.is_active !== true && !secret.startsWith(IMPERSONATION_PREFIX)) || !accountSecretMatches(String(user.id), tags.password, secret)) {
    return fail("กรุณาเข้าสู่ระบบใหม่");
  }
  // ผู้ดูแล → สถานะสาขาของเจ้าของ (เฉพาะสาขาที่ดูแล)
  let owner = user;
  if (user.role === "manager") {
    const { data: o } = await main.from("user_profiles").select("*").eq("id", tags.ownerId).maybeSingle();
    if (!o) return fail("ไม่พบบัญชีเจ้าของ", 404);
    owner = o;
  }
  try {
    const st = await ownerAccountStatus(owner);
    let branches = st.branches;
    if (user.role === "manager" && !tags.branches.includes("all")) branches = branches.filter((b) => tags.branches.includes(b.id));
    return NextResponse.json(
      {
        ok: true,
        isOwner: user.role !== "manager",
        // แพ็กเกจต่อบัญชี (2026-12-04): ใช้เช็กจำนวนสาขาที่สร้างได้
        account: { plan: st.account.plan, branchCount: st.account.branchCount, branchLimit: st.account.branchLimit },
        branches: branches.map((b) => ({ id: b.id, name: b.name, plan: b.plan, period: b.period, expiresAt: b.expiresAt, locked: b.locked, trial: b.trial, graceUntil: b.graceUntil })),
      },
      { headers: noStore }
    );
  } catch (e: any) {
    // ตรวจไม่ได้ (ยังไม่ได้รัน SQL / ฐานล่ม) = ไม่ล็อก
    return NextResponse.json({ ok: true, isOwner: user.role !== "manager", branches: [], warning: e?.message }, { headers: noStore });
  }
}
