import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, listDatabases, MAIN_DB_KEY, normalizeDbKey, serviceKeyFor } from "@/lib/db-registry";
import { resolvePublicOrigin } from "@/lib/public-origin";

export const runtime = "nodejs";

/**
 * API หน้า dev (/dev): ตั้ง LINE OA (Token / Secret) ของทุกสาขา ทุกฐานข้อมูล
 * - Slip2Go ใช้คีย์กลางคีย์เดียวทุกสาขา (SLIP2GO_SECRET_KEY ใน .env) — หน้านี้แสดงแค่สถานะ
 * - ใช้ได้เฉพาะคนที่มีรหัส DEV_PANEL_CODE ใน .env (ไม่มีรหัสใน .env = ปิดหน้า dev)
 * - คืนค่าเฉพาะ 4 ตัวท้ายของกุญแจ ไม่ส่งกุญแจเต็มกลับไปที่เบราว์เซอร์
 * - หน้าตั้งค่าของลูกค้าแก้ค่าเหล่านี้ไม่ได้แล้ว (src/lib/supabase-relational.ts ไม่ส่งค่า LINE)
 */

const noStore = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function devCodeOk(code: unknown): boolean {
  const expected = (process.env.DEV_PANEL_CODE || "").trim();
  const given = String(code || "").trim();
  if (expected.length < 6 || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

function serviceClient(dbKey: string) {
  const url = getDbConfig(dbKey).url;
  const key = serviceKeyFor(dbKey);
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const tail = (v?: string | null) => {
  const s = String(v || "").trim();
  return s ? `…${s.slice(-4)}` : "";
};

async function readSettings(db: ReturnType<typeof serviceClient>) {
  const res = await db!.from("branch_settings").select("property_id, line_channel_access_token, line_channel_secret");
  return { rows: (res.data || []) as any[], error: res.error };
}

async function listAll(req: NextRequest) {
  const mainDb = serviceClient(MAIN_DB_KEY);
  const { data: accounts } = mainDb
    ? await mainDb.from("user_profiles").select("id, full_name, phone, data_db")
    : { data: [] as any[] };

  const databases: any[] = [];
  for (const cfg of listDatabases()) {
    const db = serviceClient(cfg.key);
    if (!db) {
      databases.push({ key: cfg.key, error: "ไม่มี service key ของฐานนี้ใน .env", branches: [] });
      continue;
    }
    const { data: props, error: propErr } = await db.from("properties").select("id, name, owner_id").order("id");
    const settings = await readSettings(db);
    const branches = (props || []).map((p: any) => {
      const s = settings.rows.find((r) => String(r.property_id) === String(p.id));
      const owner = (accounts || []).find((a: any) => String(a.id) === String(p.owner_id));
      return {
        propertyId: p.id,
        name: p.name,
        ownerId: p.owner_id || "",
        ownerName: owner?.full_name || "",
        tokenTail: tail(s?.line_channel_access_token),
        secretTail: tail(s?.line_channel_secret),
      };
    });
    databases.push({
      key: cfg.key,
      host: cfg.url.replace(/^https:\/\/([a-z0-9]{4})[a-z0-9]*\./, "$1…."),
      error: propErr?.message || settings.error?.message || "",
      branches,
    });
  }

  const origin = await resolvePublicOrigin(req).catch(() => "");
  return NextResponse.json(
    {
      ok: true,
      webhookUrl: origin ? `${origin}/api/line/webhook` : "",
      // Slip2Go: คีย์กลางคีย์เดียวทุกสาขา (บอกแค่ว่าตั้งแล้วหรือยัง ไม่ส่งคีย์)
      slip2goConfigured: Boolean((process.env.SLIP2GO_SECRET_KEY || "").trim()),
      accounts: (accounts || []).map((a: any) => ({ id: a.id, name: a.full_name, db: a.data_db || MAIN_DB_KEY })),
      databases,
    },
    { headers: noStore }
  );
}

async function saveBranch(body: any) {
  const dbKey = normalizeDbKey(body.db);
  const propertyId = String(body.propertyId || "").trim();
  const db = serviceClient(dbKey);
  if (!db || !propertyId) return NextResponse.json({ ok: false, error: "ข้อมูลไม่ครบ" }, { status: 400, headers: noStore });

  // undefined = ไม่แก้ · "" = ลบค่า
  const pick = (v: unknown) => (v === undefined || v === null ? undefined : String(v).trim());
  const token = pick(body.lineChannelAccessToken);
  const secret = pick(body.lineChannelSecret);
  if (token === undefined && secret === undefined) {
    return NextResponse.json({ ok: false, error: "ไม่มีค่าที่ต้องบันทึก" }, { status: 400, headers: noStore });
  }

  const { data: prop } = await db.from("properties").select("id, name, owner_id").eq("id", propertyId).maybeSingle();
  if (!prop) return NextResponse.json({ ok: false, error: "ไม่พบสาขานี้ในฐาน " + dbKey }, { status: 404, headers: noStore });

  // 1 LINE OA = 1 บัญชี: Secret/Token นี้ต้องไม่ถูกใช้กับสาขาของบัญชีอื่น (ตรวจทุกฐาน)
  if (secret || token) {
    for (const cfg of listDatabases()) {
      const other = serviceClient(cfg.key);
      if (!other) continue;
      const { rows } = await readSettings(other);
      const clash = rows.filter(
        (r) =>
          (secret && String(r.line_channel_secret || "").trim() === secret) ||
          (token && String(r.line_channel_access_token || "").trim() === token)
      );
      if (clash.length === 0) continue;
      const { data: owners } = await other
        .from("properties")
        .select("id, owner_id")
        .in("id", clash.map((r) => r.property_id).filter(Boolean));
      const foreign = (owners || []).find((o: any) => String(o.owner_id || "") !== String(prop.owner_id || ""));
      if (foreign) {
        return NextResponse.json(
          { ok: false, error: `LINE OA นี้ถูกใช้กับสาขา ${foreign.id} ของบัญชีอื่นแล้ว (ฐาน ${cfg.key}) — 1 OA ใช้ได้กับบัญชีเดียว` },
          { status: 409, headers: noStore }
        );
      }
    }
  }

  // เจ้าของเดียวกันใช้ OA เดียวกันทุกสาขา → ตั้งให้ทุกสาขาของบัญชีนี้ในฐานนี้
  const { data: siblings } = prop.owner_id
    ? await db.from("properties").select("id").eq("owner_id", prop.owner_id)
    : { data: [{ id: prop.id }] };
  const targetIds: string[] = Array.from(new Set([prop.id, ...(siblings || []).map((s: any) => s.id)]));

  const patch: Record<string, any> = {};
  if (token !== undefined) patch.line_channel_access_token = token;
  if (secret !== undefined) patch.line_channel_secret = secret;

  for (const id of targetIds) {
    const rowPatch = patch;
    const { data: existing } = await db.from("branch_settings").select("property_id").eq("property_id", id).maybeSingle();
    const write = existing
      ? db.from("branch_settings").update({ ...rowPatch, updated_at: new Date().toISOString() }).eq("property_id", id)
      : db.from("branch_settings").insert({ property_id: id, ...rowPatch });
    const { error } = await write;
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500, headers: noStore });
  }

  return NextResponse.json({ ok: true, updated: targetIds }, { headers: noStore });
}

export async function POST(req: NextRequest) {
  if (!(process.env.DEV_PANEL_CODE || "").trim()) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่ได้เปิดหน้า dev: ใส่ DEV_PANEL_CODE (อย่างน้อย 6 ตัว) ใน .env แล้วรีสตาร์ทเว็บ" },
      { status: 503, headers: noStore }
    );
  }
  const body = await req.json().catch(() => ({}));
  if (!devCodeOk(body.code)) {
    // หน่วงเวลาเล็กน้อยกันเดารหัสรัว ๆ
    await new Promise((r) => setTimeout(r, 800));
    return NextResponse.json({ ok: false, error: "รหัส dev ไม่ถูกต้อง" }, { status: 401, headers: noStore });
  }
  try {
    if (body.action === "list") return await listAll(req);
    if (body.action === "save") return await saveBranch(body);
    return NextResponse.json({ ok: false, error: "action ไม่ถูกต้อง" }, { status: 400, headers: noStore });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "เกิดข้อผิดพลาด" }, { status: 500, headers: noStore });
  }
}
