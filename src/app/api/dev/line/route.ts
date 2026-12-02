import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { promises as fsp } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, listDatabases, MAIN_DB_KEY, normalizeDbKey, serviceKeyFor } from "@/lib/db-registry";
import { resolvePublicOrigin } from "@/lib/public-origin";
import { resolveSlip2goKey, setSystemSetting, SLIP2GO_SETTING_KEY } from "@/lib/system-settings";

export const runtime = "nodejs";

/**
 * API หน้าผู้ดูแลระบบ (/developer): จัดการลูกค้าทุกบัญชี ทุกฐานข้อมูล
 * - บัญชี: เปลี่ยนรหัสผ่าน, เปิด/ปิดบัญชี (user_profiles ในฐานหลัก)
 * - LINE OA (Token / Secret) ของทุกสาขา
 * - Slip2Go ใช้คีย์กลางคีย์เดียวทุกสาขา: ตั้งจากหน้านี้ (system_settings ในฐานหลัก) → ไม่มี = SLIP2GO_SECRET_KEY ใน .env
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
    ? await mainDb.from("user_profiles").select("id, full_name, phone, email, role, is_active, data_db, created_at").order("id")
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
  const slip2go = await resolveSlip2goKey();
  return NextResponse.json(
    {
      ok: true,
      webhookUrl: origin ? `${origin}/api/line/webhook` : "",
      // Slip2Go: คีย์กลางคีย์เดียวทุกสาขา (ส่งแค่ที่มา + 4 ตัวท้าย ไม่ส่งคีย์)
      slip2goConfigured: Boolean(slip2go.key),
      slip2goSource: slip2go.source,
      slip2goTail: tail(slip2go.key),
      // ไม่ส่งรหัสผ่าน (assigned_branch_ids มี pwd:...) กลับไปเด็ดขาด
      accounts: (accounts || []).map((a: any) => {
        const dbKey = a.data_db || MAIN_DB_KEY;
        const branches = (databases.find((d) => d.key === dbKey)?.branches || []).filter((b: any) => String(b.ownerId) === String(a.id));
        return {
          id: a.id,
          name: a.full_name,
          phone: a.phone || "",
          email: a.email || "",
          role: a.role || "owner",
          active: a.is_active === true,
          db: dbKey,
          createdAt: a.created_at || "",
          branchCount: branches.length,
          lineConnected: branches.some((b: any) => b.tokenTail && b.secretTail),
        };
      }),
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

/** เปลี่ยนรหัสผ่านบัญชี (เก็บเป็นแท็ก pwd:... ใน user_profiles.assigned_branch_ids ของฐานหลัก) */
async function setPassword(body: any) {
  const accountId = String(body.accountId || "").trim();
  const newPassword = String(body.newPassword || "");
  if (!accountId) return NextResponse.json({ ok: false, error: "ไม่ระบุบัญชี" }, { status: 400, headers: noStore });
  if (newPassword.length < 6) {
    return NextResponse.json({ ok: false, error: "รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร" }, { status: 400, headers: noStore });
  }
  const mainDb = serviceClient(MAIN_DB_KEY);
  if (!mainDb) return NextResponse.json({ ok: false, error: "ไม่มี service key ของฐานหลัก" }, { status: 500, headers: noStore });
  const { data: acc } = await mainDb.from("user_profiles").select("id, assigned_branch_ids").eq("id", accountId).maybeSingle();
  if (!acc) return NextResponse.json({ ok: false, error: "ไม่พบบัญชีนี้" }, { status: 404, headers: noStore });
  const tags: string[] = Array.isArray(acc.assigned_branch_ids) ? acc.assigned_branch_ids : [];
  const nextTags = [...tags.filter((x) => !(typeof x === "string" && x.startsWith("pwd:"))), `pwd:${newPassword}`];
  const { error } = await mainDb
    .from("user_profiles")
    .update({ assigned_branch_ids: nextTags, updated_at: new Date().toISOString() })
    .eq("id", accountId);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500, headers: noStore });
  return NextResponse.json({ ok: true }, { headers: noStore });
}

/** เปิด / ปิดบัญชี (ปิดแล้วล็อกอินไม่ได้ ข้อมูลหอไม่ถูกลบ) */
async function setActive(body: any) {
  const accountId = String(body.accountId || "").trim();
  if (!accountId) return NextResponse.json({ ok: false, error: "ไม่ระบุบัญชี" }, { status: 400, headers: noStore });
  const mainDb = serviceClient(MAIN_DB_KEY);
  if (!mainDb) return NextResponse.json({ ok: false, error: "ไม่มี service key ของฐานหลัก" }, { status: 500, headers: noStore });
  const { data, error } = await mainDb
    .from("user_profiles")
    .update({ is_active: Boolean(body.active), updated_at: new Date().toISOString() })
    .eq("id", accountId)
    .select("id");
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500, headers: noStore });
  if (!data?.length) return NextResponse.json({ ok: false, error: "ไม่พบบัญชีนี้" }, { status: 404, headers: noStore });
  return NextResponse.json({ ok: true }, { headers: noStore });
}

// ---------------------------------------------------------------------------
// เพิ่มฐานข้อมูลใหม่จากหน้าผู้ดูแล (ขั้นตอนเดียวกับ docs/วิธีเพิ่มฐานข้อมูลลูกค้าใหม่.pdf)
// ---------------------------------------------------------------------------
const REQUIRED_TABLES = [
  "user_profiles", "properties", "branch_settings", "tenants", "rooms", "contracts", "daily_bookings",
  "invoices", "invoice_items", "payment_slips", "meter_readings", "repairs", "expenses", "activity_logs",
  "contract_sign_requests", "line_reminder_logs", "contract_addenda",
];

async function readSetupSql() {
  const sql = await fsp.readFile(path.join(process.cwd(), "docs", "setup_new_database.sql"), "utf8");
  return NextResponse.json({ ok: true, sql }, { headers: noStore });
}

function cleanDbInput(body: any) {
  return {
    key: String(body.key || "").trim(),
    url: String(body.url || "").trim().replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, ""),
    anonKey: String(body.anonKey || "").trim(),
    secretKey: String(body.secretKey || "").trim(),
  };
}

/** ตรวจฐานใหม่: รูปแบบกุญแจ, ต่อได้, มีตารางครบ, publishable key อ่านตารางแอปได้ */
async function checkNewDb(input: ReturnType<typeof cleanDbInput>) {
  const problems: string[] = [];
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(input.url)) problems.push("Project URL ต้องเป็นรูปแบบ https://xxxx.supabase.co");
  if (!input.anonKey.startsWith("sb_publishable_") && !/^eyJ/.test(input.anonKey)) problems.push("Publishable key ต้องขึ้นต้นด้วย sb_publishable_");
  if (/^sb_secret_/.test(input.anonKey)) problems.push("ช่อง Publishable key ใส่ secret key ผิดช่อง");
  if (!input.secretKey.startsWith("sb_secret_") && !/^eyJ/.test(input.secretKey)) problems.push("Secret key ต้องขึ้นต้นด้วย sb_secret_");
  const known = listDatabases().find((d) => d.url === input.url);
  if (known) problems.push(`ฐานนี้มีอยู่ในระบบแล้ว (ชื่อ ${known.key})`);
  if (problems.length) return { ok: false, problems, tables: 0, missing: [] as string[] };

  let tables: string[] = [];
  try {
    const res = await fetch(input.url + "/rest/v1/", {
      headers: { apikey: input.secretKey, Authorization: "Bearer " + input.secretKey, Accept: "application/openapi+json" },
      signal: AbortSignal.timeout(10000),
    });
    if (res.status === 401 || res.status === 403) problems.push("Secret key ไม่ถูกต้อง (ฐานปฏิเสธการเชื่อมต่อ)");
    else if (!res.ok) problems.push(`เชื่อมต่อฐานไม่ได้ (HTTP ${res.status})`);
    else tables = Object.keys((await res.json())?.definitions || {});
  } catch (e: any) {
    problems.push("เชื่อมต่อฐานไม่ได้: " + (e?.cause?.code === "ENOTFOUND" ? "ไม่พบ project นี้ (URL ผิด หรือ project ถูกลบ/หยุดอยู่)" : e?.message));
  }
  const missing = tables.length ? REQUIRED_TABLES.filter((t) => !tables.includes(t)) : [];
  if (tables.length && missing.length) problems.push(`ยังไม่ได้สร้างตาราง (ขาด ${missing.length} ตาราง) — รัน SQL ในขั้นที่ 2 ก่อน`);
  if (tables.length && !missing.length) {
    try {
      const r = await fetch(input.url + "/rest/v1/properties?select=id&limit=1", {
        headers: { apikey: input.anonKey, Authorization: "Bearer " + input.anonKey },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) problems.push(`Publishable key ใช้อ่านตารางไม่ได้ (HTTP ${r.status})`);
    } catch (e: any) {
      problems.push("ทดสอบ Publishable key ไม่ได้: " + e?.message);
    }
  }
  return { ok: problems.length === 0, problems, tables: tables.length, missing };
}

function nextDbKey(): string {
  const used = new Set(listDatabases().map((d) => d.key));
  for (let n = 2; n < 1000; n++) if (!used.has(`db${n}`)) return `db${n}`;
  return `db${Date.now()}`;
}

/** เขียนฐานใหม่ลง .env (NEXT_PUBLIC_EXTRA_DATABASES + SUPABASE_EXTRA_SERVICE_KEYS) — สำรองไฟล์เดิมก่อน */
async function addDatabase(body: any) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { ok: false, error: "เพิ่มฐานผ่านหน้าเว็บได้เฉพาะตอนรันในเครื่อง (npm run dev) — บนเซิร์ฟเวอร์จริงให้แก้ .env ตามเอกสาร" },
      { status: 400, headers: noStore }
    );
  }
  const input = cleanDbInput(body);
  if (!input.key) input.key = nextDbKey();
  if (!/^[a-z0-9_-]{1,32}$/i.test(input.key) || input.key === MAIN_DB_KEY) {
    return NextResponse.json({ ok: false, error: "ชื่อฐานใช้ได้แค่ตัวอังกฤษ/ตัวเลข เช่น db3" }, { status: 400, headers: noStore });
  }
  if (listDatabases().some((d) => d.key === input.key)) {
    return NextResponse.json({ ok: false, error: `ชื่อฐาน ${input.key} มีอยู่แล้ว` }, { status: 409, headers: noStore });
  }
  const check = await checkNewDb(input);
  if (!check.ok) return NextResponse.json({ ok: false, error: check.problems.join(" · ") }, { status: 400, headers: noStore });

  const envPath = path.join(process.cwd(), ".env");
  const raw = await fsp.readFile(envPath, "utf8");
  const nl = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  const findLine = (name: string) => lines.findIndex((l) => l.startsWith(name + "="));
  const parse = (name: string, fallback: any) => {
    const i = findLine(name);
    if (i < 0) return fallback;
    try {
      return JSON.parse(lines[i].slice(name.length + 1).trim().replace(/^'|'$/g, ""));
    } catch {
      return null;
    }
  };
  const extra = parse("NEXT_PUBLIC_EXTRA_DATABASES", []);
  const keys = parse("SUPABASE_EXTRA_SERVICE_KEYS", {});
  if (!Array.isArray(extra) || !keys || typeof keys !== "object") {
    return NextResponse.json(
      { ok: false, error: "บรรทัด NEXT_PUBLIC_EXTRA_DATABASES / SUPABASE_EXTRA_SERVICE_KEYS ใน .env รูปแบบผิด — แก้ให้ถูกก่อน" },
      { status: 500, headers: noStore }
    );
  }
  extra.push({ key: input.key, url: input.url, anonKey: input.anonKey });
  keys[input.key] = input.secretKey;
  const set = (name: string, value: string) => {
    const i = findLine(name);
    const line = `${name}='${value}'`;
    if (i >= 0) lines[i] = line;
    else lines.push(line);
  };
  set("NEXT_PUBLIC_EXTRA_DATABASES", JSON.stringify(extra));
  set("SUPABASE_EXTRA_SERVICE_KEYS", JSON.stringify(keys));

  const backup = path.join(process.cwd(), `.env.backup-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  await fsp.writeFile(backup, raw, "utf8");
  await fsp.writeFile(envPath, lines.join(nl), "utf8");
  return NextResponse.json({ ok: true, key: input.key, backup: path.basename(backup), tables: check.tables }, { headers: noStore });
}

export async function POST(req: NextRequest) {
  if (!(process.env.DEV_PANEL_CODE || "").trim()) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่ได้เปิดหน้าผู้ดูแลระบบ: ใส่ DEV_PANEL_CODE (อย่างน้อย 6 ตัว) ใน .env แล้วรีสตาร์ทเว็บ" },
      { status: 503, headers: noStore }
    );
  }
  const body = await req.json().catch(() => ({}));
  if (!devCodeOk(body.code)) {
    // หน่วงเวลาเล็กน้อยกันเดารหัสรัว ๆ
    await new Promise((r) => setTimeout(r, 800));
    return NextResponse.json({ ok: false, error: "รหัสผู้ดูแลระบบไม่ถูกต้อง" }, { status: 401, headers: noStore });
  }
  try {
    if (body.action === "list") return await listAll(req);
    if (body.action === "save") return await saveBranch(body);
    if (body.action === "setPassword") return await setPassword(body);
    if (body.action === "setActive") return await setActive(body);
    if (body.action === "setupSql") return await readSetupSql();
    if (body.action === "testDb") {
      const result = await checkNewDb(cleanDbInput(body));
      return NextResponse.json({ ok: true, result, suggestedKey: nextDbKey() }, { headers: noStore });
    }
    if (body.action === "addDb") return await addDatabase(body);
    if (body.action === "setSlip2go") {
      const err = await setSystemSetting(SLIP2GO_SETTING_KEY, String(body.key ?? ""));
      if (err) return NextResponse.json({ ok: false, error: err }, { status: 500, headers: noStore });
      return NextResponse.json({ ok: true }, { headers: noStore });
    }
    return NextResponse.json({ ok: false, error: "action ไม่ถูกต้อง" }, { status: 400, headers: noStore });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "เกิดข้อผิดพลาด" }, { status: 500, headers: noStore });
  }
}
