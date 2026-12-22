import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isReleasedDb, MAIN_DB_KEY } from "@/lib/db-registry";
import { accountSecretMatches, IMPERSONATION_PREFIX } from "@/lib/impersonation";
import { parseStaffTags } from "@/lib/staff";
import { service } from "@/lib/billing";

export const runtime = "nodejs";

/**
 * 1 บัญชี = เข้าใช้งานได้ทีละ 1 เครื่อง (ผู้ใช้ขอ 2026-12-22) — ตาราง user_sessions (docs/supabase_user_sessions.sql)
 * - action "claim": เข้าสู่ระบบด้วยรหัสผ่าน → เครื่องนี้เป็นเครื่องปัจจุบัน (เครื่องอื่นของบัญชีนี้จะเด้งออก)
 * - action "check": เครื่องนี้ยังเป็นเครื่องปัจจุบันไหม (เบราว์เซอร์เช็กทุก 15 วินาที + ตอนกลับมาที่แท็บ)
 * Basic auth = รหัสบัญชี:รหัสผ่าน (เหมือน /api/plan-status)
 * dev เข้าบัญชีแทน (กุญแจ imp:) ไม่นับเป็นเครื่องของลูกค้า — ไม่เขียนทับ ลูกค้าไม่เด้ง
 * ตารางยังไม่มี / ฐานล่ม = ไม่บังคับ (active: true) — ไม่ให้ทุกคนโดนเตะออกเพราะระบบเก็บไม่ได้
 */
export async function POST(req: NextRequest) {
  const noStore = { "Cache-Control": "no-store" };
  const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: noStore });
  const fail = (error: string, status = 401) => json({ ok: false, error }, status);

  const header = req.headers.get("authorization") || "";
  if (!header.startsWith("Basic ")) return fail("กรุณาเข้าสู่ระบบใหม่");
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const split = decoded.indexOf(":");
  if (split < 1) return fail("กรุณาเข้าสู่ระบบใหม่");
  const userId = decoded.slice(0, split);
  const secret = decoded.slice(split + 1);

  const body = await req.json().catch(() => ({}));
  const action = body?.action === "claim" ? "claim" : "check";
  const sessionId = String(body?.sessionId || "");

  // dev เข้าบัญชีแทน: ไม่ยุ่งกับเครื่องของลูกค้า
  if (secret.startsWith(IMPERSONATION_PREFIX)) return json({ ok: true, active: true, sessionId: "imp" });

  const main = service(MAIN_DB_KEY);
  if (!main) return json({ ok: true, active: true, sessionId, skipped: "no-db" });
  const { data: user } = await main.from("user_profiles").select("*").eq("id", userId).maybeSingle();
  if (!user || isReleasedDb(user.data_db) || user.is_active !== true) return fail("กรุณาเข้าสู่ระบบใหม่");
  const tags = parseStaffTags(user.assigned_branch_ids);
  if (!accountSecretMatches(String(user.id), tags.password, secret)) return fail("กรุณาเข้าสู่ระบบใหม่");

  if (action === "claim") {
    const newId = randomUUID();
    const device = String(req.headers.get("user-agent") || "").slice(0, 200);
    const { error } = await main
      .from("user_sessions")
      .upsert({ user_id: String(user.id), session_id: newId, device, created_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) return json({ ok: true, active: true, sessionId: newId, skipped: error.message });
    return json({ ok: true, active: true, sessionId: newId });
  }

  const { data: row, error } = await main.from("user_sessions").select("session_id").eq("user_id", String(user.id)).maybeSingle();
  if (error) return json({ ok: true, active: true, skipped: error.message });
  // ยังไม่มีแถว (บัญชีที่ล็อกอินไว้ก่อนเปิดระบบนี้) = ยังไม่บังคับ — เครื่องจะ claim เอง
  if (!row) return json({ ok: true, active: true, unclaimed: true });
  return json({ ok: true, active: Boolean(sessionId) && row.session_id === sessionId });
}
