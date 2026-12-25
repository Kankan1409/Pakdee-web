import { NextRequest, NextResponse } from "next/server";
import { clearDevLoginFailures, devLockStatus, devPanelConfigured, devUsers, identifyDev, readDevLogs, recordDevLoginFailure, writeDevLog, type DevLockStatus } from "@/lib/dev-audit";
import { promises as fsp } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, isReleasedDb, listDatabases, MAIN_DB_KEY, normalizeDbKey, RELEASED_DB_PREFIX, serviceKeyFor } from "@/lib/db-registry";
import { resolvePublicOrigin } from "@/lib/public-origin";
import { clearLineSuspensionCache } from "@/lib/line/account-suspension";
import { createImpersonationToken } from "@/lib/impersonation";
import { buildSessionForAccount } from "@/lib/session-builder";
import { parseStaffTags } from "@/lib/staff";
import { readCustomerLogs } from "@/lib/customer-logs";
import { hashPassword } from "@/lib/password";
import { applyExpiredPlans, getBillingConfig, ownerAccountStatus, saveBillingConfig, setAccountPlan } from "@/lib/billing";
import { saveSystemLine, systemLineSummary } from "@/lib/system-line";
import { branchLockState } from "@/lib/plan-rules";
import { getSystemSetting, resolveSlip2goKey, setSystemSetting, SLIP2GO_SETTING_KEY } from "@/lib/system-settings";

export const runtime = "nodejs";

/**
 * API หน้าผู้ดูแลระบบ (/developer): จัดการลูกค้าทุกบัญชี ทุกฐานข้อมูล
 * - บัญชี: เปลี่ยนรหัสผ่าน, เปิด/ปิดบัญชี (user_profiles ในฐานหลัก)
 * - LINE OA (Token / Secret) ของทุกสาขา
 * - Slip2Go ใช้คีย์กลางคีย์เดียวทุกสาขา: ตั้งจากหน้านี้ (system_settings ในฐานหลัก) → ไม่มี = SLIP2GO_SECRET_KEY ใน .env
 * - ใช้ได้เฉพาะ dev ที่มีรหัสใน .env: DEV_PANEL_USERS (คนละรหัส → log รู้ว่าใครทำ) หรือ DEV_PANEL_CODE (รหัสกลาง)
 * - คืนค่าเฉพาะ 4 ตัวท้ายของกุญแจ ไม่ส่งกุญแจเต็มกลับไปที่เบราว์เซอร์
 * - หน้าตั้งค่าของลูกค้าแก้ค่าเหล่านี้ไม่ได้แล้ว (src/lib/supabase-relational.ts ไม่ส่งค่า LINE)
 */

const noStore = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };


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

/** รหัส project = ส่วนหน้าของ URL (https://<ref>.supabase.co) — ไม่ใช่ความลับ (อยู่ในเบราว์เซอร์ทุกคนอยู่แล้ว) */
const projectRef = (url: string) => (url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/i)?.[1] || "").toLowerCase();
const dbNameSettingKey = (dbKey: string) => `db_name:${dbKey}`;
/** เมลบัญชี Supabase ที่สร้าง project นี้ (dev พิมพ์ตั้งเอง — Supabase ไม่มีช่องให้อ่านเมลเจ้าของ) */
const dbAccountSettingKey = (dbKey: string) => `db_account:${dbKey}`;

/**
 * ชื่อ project จริงใน Supabase: ใส่ SUPABASE_ACCESS_TOKEN (Personal access token จาก supabase.com/dashboard/account/tokens)
 * ใน .env → ดึงชื่อให้อัตโนมัติ · ไม่มี = ใช้ชื่อที่ dev พิมพ์ตั้งไว้เองในหน้านี้ (system_settings)
 */
let projectNameCache: { at: number; map: Map<string, string> } | null = null;
async function supabaseProjectNames(): Promise<Map<string, string> | null> {
  const token = (process.env.SUPABASE_ACCESS_TOKEN || "").trim();
  if (!token) return null;
  if (projectNameCache && Date.now() - projectNameCache.at < 5 * 60_000) return projectNameCache.map;
  try {
    const res = await fetch("https://api.supabase.com/v1/projects", {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const list = (await res.json()) as any[];
    const map = new Map<string, string>();
    for (const p of Array.isArray(list) ? list : []) {
      const ref = String(p?.id || p?.ref || "").toLowerCase();
      if (ref) map.set(ref, String(p?.name || ""));
    }
    projectNameCache = { at: Date.now(), map };
    return map;
  } catch {
    return null;
  }
}

async function listAll(req: NextRequest) {
  const mainDb = serviceClient(MAIN_DB_KEY);
  const { data: accounts } = mainDb
    ? await mainDb.from("user_profiles").select("id, full_name, phone, email, role, is_active, data_db, created_at, assigned_branch_ids").order("id")
    : { data: [] as any[] };

  const projectNames = await supabaseProjectNames();
  const databases: any[] = [];
  for (const cfg of listDatabases()) {
    const ref = projectRef(cfg.url);
    const fromApi = ref ? projectNames?.get(ref) || "" : "";
    const manual = fromApi ? "" : await getSystemSetting(dbNameSettingKey(cfg.key));
    const projectInfo = {
      ref,
      dashboardUrl: ref ? `https://supabase.com/dashboard/project/${ref}` : "",
      projectName: fromApi || manual,
      projectNameSource: fromApi ? "supabase" : manual ? "manual" : "none",
      supabaseAccount: await getSystemSetting(dbAccountSettingKey(cfg.key)),
    };
    const db = serviceClient(cfg.key);
    if (!db) {
      databases.push({ key: cfg.key, ...projectInfo, error: "ไม่มี service key ของฐานนี้ใน .env", branches: [] });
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
      ...projectInfo,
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
        const dbBranches = databases.find((d) => d.key === dbKey)?.branches || [];
        // ผู้ดูแล (src/lib/staff.ts): สาขาเป็นของเจ้าของ → นับสาขาที่ได้รับมอบหมาย ("all" = ทุกสาขาของเจ้าของ)
        // แท็ก assigned_branch_ids มีรหัสผ่าน — อ่านที่นี่เท่านั้น ไม่ส่งออกไป
        const isStaff = a.role === "manager";
        const staff = isStaff ? parseStaffTags(a.assigned_branch_ids) : null;
        const owner = staff ? (accounts || []).find((u: any) => String(u.id) === staff.ownerId) : null;
        const branches = staff
          ? dbBranches.filter(
              (b: any) =>
                String(b.ownerId) === staff.ownerId && (staff.branches.includes("all") || staff.branches.includes(String(b.propertyId)))
            )
          : dbBranches.filter((b: any) => String(b.ownerId) === String(a.id));
        return {
          ownerId: staff?.ownerId || "",
          ownerName: owner?.full_name || "",
          allBranches: Boolean(staff?.branches.includes("all")),
          branchNames: branches.map((b: any) => b.name),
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

  // แต่ละสาขาตั้ง LINE OA ของตัวเองได้ (ผู้ใช้ขอ 2026-12-03) — ค่าปกติ = เฉพาะสาขานี้
  // ติ๊ก "ใช้กับทุกสาขาของเจ้าของ" (applyToAll) = ตั้งให้ทุกสาขาของบัญชีนี้ในฐานนี้ (OA เดียว → ผู้เช่าเลือกอาคารในแชต)
  // สาขาที่ยังไม่ตั้ง OA เลย ยังยืม OA ของสาขาอื่นของเจ้าของเดียวกันได้เหมือนเดิม (DatabaseService.getBranchSettings)
  const { data: siblings } =
    body.applyToAll && prop.owner_id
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
  const nextTags = [...tags.filter((x) => !(typeof x === "string" && x.startsWith("pwd:"))), `pwd:${hashPassword(newPassword)}`];
  const { error } = await mainDb
    .from("user_profiles")
    .update({ assigned_branch_ids: nextTags, updated_at: new Date().toISOString() })
    .eq("id", accountId);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500, headers: noStore });
  return NextResponse.json({ ok: true }, { headers: noStore });
}

/** เปิด / ปิดบัญชี (ปิดแล้วล็อกอินไม่ได้ + LINE OA ของบัญชีหยุดทำงาน · ข้อมูลหอไม่ถูกลบ) */
async function setActive(body: any) {
  const accountId = String(body.accountId || "").trim();
  if (!accountId) return NextResponse.json({ ok: false, error: "ไม่ระบุบัญชี" }, { status: 400, headers: noStore });
  const mainDb = serviceClient(MAIN_DB_KEY);
  if (!mainDb) return NextResponse.json({ ok: false, error: "ไม่มี service key ของฐานหลัก" }, { status: 500, headers: noStore });
  if (body.active) {
    const { data: acc } = await mainDb.from("user_profiles").select("data_db").eq("id", accountId).maybeSingle();
    if (isReleasedDb(acc?.data_db)) {
      return NextResponse.json(
        { ok: false, error: "เปิดบัญชีนี้ไม่ได้ — ฐานข้อมูลของบัญชีถูกคืน/ล้างไปแล้ว (บัญชีไม่มีฐาน)" },
        { status: 400, headers: noStore }
      );
    }
  }
  const { data, error } = await mainDb
    .from("user_profiles")
    .update({ is_active: Boolean(body.active), updated_at: new Date().toISOString() })
    .eq("id", accountId)
    .select("id");
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500, headers: noStore });
  if (!data?.length) return NextResponse.json({ ok: false, error: "ไม่พบบัญชีนี้" }, { status: 404, headers: noStore });
  // LINE OA ของบัญชีนี้หยุด/กลับมาทำงานทันที (src/lib/line/account-suspension.ts)
  clearLineSuspensionCache();
  return NextResponse.json({ ok: true }, { headers: noStore });
}

// ---------------------------------------------------------------------------
// เพิ่มฐานข้อมูลใหม่จากหน้าผู้ดูแล (ขั้นตอนเดียวกับ docs/วิธีเพิ่มฐานข้อมูลลูกค้าใหม่.pdf)
// ---------------------------------------------------------------------------
const REQUIRED_TABLES = [
  "user_profiles", "properties", "branch_settings", "tenants", "rooms", "contracts", "daily_bookings",
  "invoices", "invoice_items", "payment_slips", "meter_readings", "repairs", "expenses", "activity_logs",
  "contract_sign_requests", "line_reminder_logs", "contract_addenda", "audit_logs",
];

// ---------------------------------------------------------------------------
// รีเซ็ตฐาน (ล้างข้อมูลหอทั้งหมด) — ทำได้เฉพาะฐานที่บัญชีเจ้าของถูกปิดแล้ว · ห้ามฐานหลัก (เก็บบัญชีทุกคน)
// สำรองทุกตารางเป็นไฟล์ JSON ใน backups/ ก่อนลบเสมอ (สำรองไม่ได้ = ไม่ลบ)
// เสร็จแล้วบัญชีเจ้าของเดิม data_db = "released:<ฐาน>" → ฐานว่างให้ลูกค้าใหม่ / บัญชีเดิมล็อกอินไม่ได้
// ---------------------------------------------------------------------------

/** ลำดับลบ: ลูกก่อนแม่ (payment_slips → invoices เป็น RESTRICT) · [ตาราง, คอลัมน์ PK] */
const RESET_TABLES: [string, string][] = [
  ["payment_slips", "id"],
  ["invoice_items", "id"],
  ["invoices", "id"],
  ["contract_addenda", "id"],
  ["contract_sign_requests", "token"],
  ["line_reminder_logs", "id"],
  ["meter_readings", "id"],
  ["repairs", "id"],
  ["expenses", "id"],
  ["daily_bookings", "id"],
  ["contracts", "id"],
  ["activity_logs", "id"],
  ["rooms", "id"],
  ["tenants", "id"],
  ["branch_settings", "id"],
  ["audit_logs", "id"],
  ["properties", "id"],
];

/** อ่านข้อมูลหอทุกตารางของฐาน (ตารางที่ไม่มีในฐานนี้ = ข้าม) — อ่านไม่ได้ = throw */
async function dumpDatabase(db: NonNullable<ReturnType<typeof serviceClient>>): Promise<Record<string, any[]>> {
  const out: Record<string, any[]> = {};
  for (const [table] of RESET_TABLES) {
    const rows: any[] = [];
    let missing = false;
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from(table).select("*").range(from, from + 999);
      if (error) {
        if (/does not exist|Could not find the table/i.test(error.message)) {
          missing = true;
          break;
        }
        throw new Error(`อ่านตาราง ${table} ไม่สำเร็จ: ${error.message}`);
      }
      rows.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    if (!missing) out[table] = rows;
  }
  return out;
}

/** Export สำรองข้อมูลหอของฐาน → ส่งไฟล์ (JSON หรือ Excel ตาม body.format) ให้เบราว์เซอร์ดาวน์โหลด (ไม่แก้อะไรในฐาน) */
async function exportDatabase(body: any) {
  const dbKey = normalizeDbKey(body.db);
  if (String(body.db || "").trim() !== dbKey) {
    return NextResponse.json({ ok: false, error: "ไม่พบฐานนี้" }, { status: 400, headers: noStore });
  }
  const db = serviceClient(dbKey);
  const mainDb = serviceClient(MAIN_DB_KEY);
  if (!db || !mainDb) return NextResponse.json({ ok: false, error: "ไม่มี service key ของฐาน" }, { status: 500, headers: noStore });
  const tables = await dumpDatabase(db);
  // บัญชีที่ใช้ฐานนี้ (เลือกเฉพาะคอลัมน์ ไม่ส่งรหัสผ่าน) — main = data_db ว่าง
  const ownersQuery = mainDb.from("user_profiles").select("id, full_name, phone, email, role, is_active, data_db, created_at");
  const { data: owners } = dbKey === MAIN_DB_KEY ? await ownersQuery.is("data_db", null) : await ownersQuery.eq("data_db", dbKey);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");

  // Excel: 1 ตาราง = 1 แผ่นงาน (อ่านง่ายสำหรับคน) · JSON = ครบทุกช่อง ใช้กู้คืนโดย dev
  if (body.format === "xlsx") {
    const { buildBackupWorkbook } = await import("@/lib/export-excel");
    const buf = await buildBackupWorkbook({ dbKey, owners: owners || [], tables });
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        ...noStore,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="pakdee-backup-${dbKey}-${stamp}.xlsx"`,
      },
    });
  }

  return new NextResponse(
    JSON.stringify({ db: dbKey, exportedAt: new Date().toISOString(), owners: owners || [], tables }, null, 1),
    {
      headers: {
        ...noStore,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="pakdee-backup-${dbKey}-${stamp}.json"`,
      },
    }
  );
}

async function resetDatabase(body: any) {
  const dbKey = String(body.db || "").trim();
  if (!dbKey || dbKey === MAIN_DB_KEY) {
    return NextResponse.json({ ok: false, error: "รีเซ็ตฐานหลัก (main) ไม่ได้ — ฐานหลักเก็บบัญชีของลูกค้าทุกคน" }, { status: 400, headers: noStore });
  }
  if (!listDatabases().some((d) => d.key === dbKey)) {
    return NextResponse.json({ ok: false, error: "ไม่พบฐานนี้" }, { status: 400, headers: noStore });
  }
  if (String(body.confirm || "").trim() !== dbKey) {
    return NextResponse.json({ ok: false, error: `พิมพ์ชื่อฐาน "${dbKey}" ให้ตรงเพื่อยืนยัน` }, { status: 400, headers: noStore });
  }
  // ใส่รหัสผู้ดูแลระบบซ้ำอีกครั้ง (กันกดพลาดตอนหน้าเปิดค้างไว้)
  if (!body.__dev || identifyDev(body.confirmCode) !== body.__dev) {
    await new Promise((r) => setTimeout(r, 800));
    return NextResponse.json({ ok: false, error: "รหัสผู้ดูแลระบบสำหรับยืนยันไม่ถูกต้อง" }, { status: 400, headers: noStore });
  }
  const mainDb = serviceClient(MAIN_DB_KEY);
  const db = serviceClient(dbKey);
  if (!mainDb || !db) return NextResponse.json({ ok: false, error: "ไม่มี service key ของฐาน" }, { status: 500, headers: noStore });

  // บัญชีที่ใช้ฐานนี้ต้องถูกปิดทั้งหมด
  const { data: owners, error: ownErr } = await mainDb.from("user_profiles").select("id, full_name, is_active, data_db, role").eq("data_db", dbKey);
  if (ownErr) return NextResponse.json({ ok: false, error: ownErr.message }, { status: 500, headers: noStore });
  const stillActive = (owners || []).filter((a: any) => a.is_active === true && a.role !== "manager");
  if (stillActive.length) {
    return NextResponse.json(
      { ok: false, error: `ต้องปิดบัญชีก่อน: ${stillActive.map((a: any) => `${a.full_name} (${a.id})`).join(", ")}` },
      { status: 400, headers: noStore }
    );
  }

  // 1) สำรองทุกตาราง
  let backup: Record<string, any[]>;
  try {
    backup = await dumpDatabase(db);
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: `${e?.message} — ยังไม่ได้ลบอะไร` }, { status: 500, headers: noStore });
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupRel = path.join("backups", `db-reset-${dbKey}-${stamp}.json`);
  try {
    await fsp.mkdir(path.join(process.cwd(), "backups"), { recursive: true });
    await fsp.writeFile(
      path.join(process.cwd(), backupRel),
      JSON.stringify({ db: dbKey, resetAt: new Date().toISOString(), owners: owners || [], tables: backup }, null, 1),
      "utf8"
    );
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: `เขียนไฟล์สำรองไม่ได้ — ยังไม่ได้ลบอะไร: ${e?.message}` }, { status: 500, headers: noStore });
  }

  // 2) ลบข้อมูล (ลูกก่อนแม่)
  const counts: Record<string, number> = {};
  for (const [table, pk] of RESET_TABLES) {
    if (!(table in backup)) continue;
    const { error } = await db.from(table).delete().not(pk, "is", null);
    if (error) {
      return NextResponse.json(
        { ok: false, error: `ลบตาราง ${table} ไม่สำเร็จ: ${error.message} — ไฟล์สำรอง: ${backupRel}`, backupFile: backupRel },
        { status: 500, headers: noStore }
      );
    }
    counts[table] = backup[table].length;
  }

  // 3) ปลดบัญชีเดิมออกจากฐาน → ฐานว่างให้ลูกค้าใหม่
  if ((owners || []).length) {
    const { error } = await mainDb
      .from("user_profiles")
      .update({ data_db: `${RELEASED_DB_PREFIX}${dbKey}`, updated_at: new Date().toISOString() })
      .eq("data_db", dbKey);
    if (error) {
      return NextResponse.json(
        { ok: false, error: `ล้างข้อมูลแล้ว แต่ปลดบัญชีออกจากฐานไม่สำเร็จ: ${error.message}`, backupFile: backupRel },
        { status: 500, headers: noStore }
      );
    }
  }
  clearLineSuspensionCache();
  return NextResponse.json({ ok: true, backupFile: backupRel, counts }, { headers: noStore });
}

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

// ---------------------------------------------------------------------------
// log ว่า dev คนไหนทำอะไร (src/lib/dev-audit.ts) — เก็บแค่ข้อมูลที่ไม่ลับ
// ---------------------------------------------------------------------------
const LOGGED_ACTIONS = new Set([
  "save", "setPassword", "setActive", "testDb", "addDb", "resetDb", "exportDb", "setDbName", "setSlip2go", "impersonate",
  "billingSetConfig", "billingSetPlan", "systemLineSave",
]);

function describeAction(body: any): { target?: string; detail: Record<string, unknown> } {
  const change = (v: unknown) => (v === undefined || v === null ? undefined : String(v).trim() ? "ตั้งใหม่" : "ลบ");
  switch (body.action) {
    case "save":
      return {
        target: `ฐาน ${body.db || MAIN_DB_KEY} · สาขา ${body.propertyId || "-"}`,
        detail: { token: change(body.lineChannelAccessToken), secret: change(body.lineChannelSecret) },
      };
    case "setPassword":
      return { target: `บัญชี ${body.accountId || "-"}`, detail: {} };
    case "setActive":
      return { target: `บัญชี ${body.accountId || "-"}`, detail: { active: Boolean(body.active) } };
    case "testDb":
    case "addDb":
      return {
        target: `ฐาน ${String(body.key || "").trim() || "-"}`,
        detail: { project: String(body.url || "").match(/^https:\/\/([a-z0-9]+)\./i)?.[1] || "" },
      };
    case "resetDb":
      return { target: `ฐาน ${body.db || "-"}`, detail: {} };
    case "exportDb":
      return { target: `ฐาน ${body.db || "-"}`, detail: { format: body.format === "xlsx" ? "Excel" : "JSON" } };
    case "setDbName":
      return {
        target: `ฐาน ${body.db || "-"}`,
        detail: { field: body.field === "account" ? "บัญชี Supabase" : "ชื่อ project", value: String(body.name ?? "").trim() },
      };
    case "setSlip2go":
      return { target: "คีย์ Slip2Go กลาง", detail: { key: change(body.key) } };
    case "impersonate":
      return { target: `บัญชี ${body.accountId || "-"}`, detail: {} };
    case "billingSetConfig":
      return {
        target: "ราคาแพ็กเกจ / พร้อมเพย์รับเงิน",
        detail: {
          prices: `PRO ${body.config?.prices?.pro?.monthly ?? "-"}/เดือน ${body.config?.prices?.pro?.yearly ?? "-"}/ปี · ELITE ${body.config?.prices?.elite?.monthly ?? "-"}/เดือน ${body.config?.prices?.elite?.yearly ?? "-"}/ปี`,
          promptpay: String(body.config?.promptpayNumber || "").replace(/\D/g, "").replace(/^(\d{3})\d+(\d{3})$/, "$1…$2"),
        },
      };
    case "systemLineSave":
      return {
        target: "LINE OA ของ PAKDEE",
        detail: { token: change(body.token), secret: change(body.secret), addFriendUrl: body.addFriendUrl ?? undefined },
      };
    case "billingSetPlan":
      return {
        target: `ฐาน ${body.db || "-"} · บัญชี ${body.ownerId || "-"}`,
        detail: { plan: String(body.plan || "").toUpperCase(), period: body.period || undefined, expiresAt: body.expiresAt || "ไม่หมดอายุ" },
      };
    default:
      return { detail: {} };
  }
}

function clientIp(req: NextRequest) {
  return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "";
}

function lockedResponse(lock: DevLockStatus) {
  const min = Math.ceil((lock.retryAfterSec || 60) / 60);
  const error =
    lock.scope === "global"
      ? `มีการใส่รหัสผิดหลายครั้ง ระบบปิดหน้าผู้ดูแลระบบชั่วคราว — ลองใหม่ในอีก ${min} นาที`
      : `ใส่รหัสผิดหลายครั้ง — ลองใหม่ในอีก ${min} นาที`;
  return NextResponse.json(
    { ok: false, locked: true, error },
    { status: 429, headers: { ...noStore, "Retry-After": String(lock.retryAfterSec || 60) } }
  );
}

export async function POST(req: NextRequest) {
  if (!devPanelConfigured()) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่ได้เปิดหน้าผู้ดูแลระบบ: ใส่ DEV_PANEL_USERS (หรือ DEV_PANEL_CODE) ใน .env แล้วรีสตาร์ทเว็บ" },
      { status: 503, headers: noStore }
    );
  }
  const body = await req.json().catch(() => ({}));
  const ip = clientIp(req);
  // กันเดารหัส: ถูกล็อกอยู่ = ไม่ตรวจรหัสเลย (src/lib/dev-audit.ts)
  const lock = await devLockStatus(ip);
  if (lock.locked) return lockedResponse(lock);
  const dev = identifyDev(body.code);
  if (!dev) {
    const after = recordDevLoginFailure(ip); // นับทันที ก่อน await (ยิงพร้อมกันก็นับครบ)
    await writeDevLog({
      dev: null,
      action: "login_failed",
      success: false,
      ip,
      detail: { requested: String(body.action || (body.login ? "login" : "-")).slice(0, 40), ...(after.locked ? { lockedNow: after.scope } : {}) },
    });
    // หน่วงเวลาเล็กน้อยกันเดารหัสรัว ๆ
    await new Promise((r) => setTimeout(r, 800));
    if (after.locked) return lockedResponse(after);
    return NextResponse.json({ ok: false, error: "รหัสผู้ดูแลระบบไม่ถูกต้อง" }, { status: 401, headers: noStore });
  }
  clearDevLoginFailures(ip);
  body.__dev = dev;

  const res = await handleAction(req, body);

  // บันทึก log: เข้าสู่ระบบ + ทุกการกระทำที่แก้ไข/ดึงข้อมูลออก
  if (body.action === "list" && body.login) {
    await writeDevLog({ dev, action: "login", success: res.ok, ip });
  } else if (LOGGED_ACTIONS.has(body.action)) {
    let result: any = {};
    if ((res.headers.get("content-type") || "").includes("application/json")) {
      result = await res.clone().json().catch(() => ({}));
    }
    const { target, detail } = describeAction(body);
    if (body.action === "resetDb" && result.backupFile) detail.backupFile = result.backupFile;
    if (body.action === "addDb" && result.backup) detail.envBackup = result.backup;
    if (body.action === "impersonate" && result.session?.name) {
      detail.accountName = result.session.name;
      detail.accountRole = result.session.role === "manager" ? "ผู้ดูแล" : "เจ้าของ";
    }
    if (body.action === "testDb") detail.passed = Boolean(result.result?.ok);
    await writeDevLog({
      dev,
      action: body.action,
      target,
      detail,
      success: res.ok && result.ok !== false,
      error: result.ok === false ? result.error : undefined,
      ip,
    });
  }
  return res;
}

/** ช่วงวันที่ (yyyy-mm-dd เวลาไทย) → เวลาเริ่ม/จบสำหรับกรอง created_at */
function dateRange(body: any): { from?: string; to?: string } {
  const ok = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
  return {
    from: ok(body.from) ? `${body.from}T00:00:00+07:00` : undefined,
    to: ok(body.to) ? `${body.to}T23:59:59.999+07:00` : undefined,
  };
}

/** log ของลูกค้าบัญชีเดียว (src/lib/customer-logs.ts) — ไม่มีทางดึงของทุกคนมารวมกัน */
async function customerLogs(accountId: string, range: { from?: string; to?: string }) {
  const mainDb = serviceClient(MAIN_DB_KEY);
  if (!mainDb) return NextResponse.json({ ok: false, error: "ไม่มี service key ของฐานหลัก" }, { status: 500, headers: noStore });
  const { data: profiles, error } = await mainDb.from("user_profiles").select("id, phone, role, data_db, assigned_branch_ids");
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500, headers: noStore });
  const r = await readCustomerLogs({
    accountId,
    range,
    profiles: profiles || [],
    dbKeys: listDatabases().map((d) => d.key),
    client: serviceClient,
  });
  return NextResponse.json(r, { status: r.ok ? 200 : 404, headers: noStore });
}

/** เฉพาะสิ่งที่ dev แก้ในบัญชีลูกค้า (ทุกฐาน) — แสดงรวมในตาราง log ผู้ดูแลระบบ */
async function devInAccountLogs(range: { from?: string; to?: string }) {
  const logs: any[] = [];
  for (const cfg of listDatabases()) {
    const db = serviceClient(cfg.key);
    if (!db) continue;
    let q = db.from("audit_logs").select("*").eq("user_role", "dev");
    if (range.from) q = q.gte("created_at", range.from);
    if (range.to) q = q.lte("created_at", range.to);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(500);
    if (error || !data?.length) continue;
    const { data: props } = await db.from("properties").select("id, name");
    const nameOf = new Map((props || []).map((p: any) => [String(p.id), p.name]));
    for (const l of data) logs.push({ ...l, db: cfg.key, branch_name: nameOf.get(String(l.property_id)) || "" });
  }
  return NextResponse.json({ ok: true, logs }, { headers: noStore });
}

async function handleAction(req: NextRequest, body: any): Promise<NextResponse> {
  try {
    if (body.action === "whoami") return NextResponse.json({ ok: true, dev: body.__dev }, { headers: noStore });
    if (body.action === "impersonate") {
      // dev เข้าบัญชีลูกค้าแทน → กุญแจชั่วคราว 8 ชม. (ไม่ส่งรหัสผ่านจริงของลูกค้า) — src/lib/impersonation.ts
      const mainDb = serviceClient(MAIN_DB_KEY);
      if (!mainDb) return NextResponse.json({ ok: false, error: "ไม่มี service key ของฐานหลัก" }, { status: 500, headers: noStore });
      const { data: accounts } = await mainDb.from("user_profiles").select("*");
      const account = (accounts || []).find((a: any) => String(a.id) === String(body.accountId || ""));
      const built = buildSessionForAccount(account, accounts || [], body.__dev);
      if (!built.session) return NextResponse.json({ ok: false, error: built.error }, { status: 400, headers: noStore });
      const t = createImpersonationToken(String(account.id), body.__dev);
      if (!t) return NextResponse.json({ ok: false, error: "ออกกุญแจไม่ได้ (ไม่มี service key ของฐานหลัก)" }, { status: 500, headers: noStore });
      return NextResponse.json({ ok: true, session: built.session, token: t.token, expiresAt: t.expiresAt }, { headers: noStore });
    }
    if (body.action === "logs") {
      const r = await readDevLogs(Number(body.limit) || 500, dateRange(body));
      return NextResponse.json({ ok: true, ...r, devs: devUsers().map((u) => u.name) }, { headers: noStore });
    }
    if (body.action === "customerLogs") return await customerLogs(String(body.accountId || ""), dateRange(body));
    if (body.action === "devInAccountLogs") return await devInAccountLogs(dateRange(body));
    // ---------- แพ็กเกจ & ราคา (src/lib/billing.ts) ----------
    if (body.action === "billingGet") {
      await applyExpiredPlans().catch(() => 0);
      const config = await getBillingConfig();
      const mainDb = serviceClient(MAIN_DB_KEY);
      const { data: subs, error: subErr } = mainDb ? await mainDb.from("plan_subscriptions").select("*") : { data: [], error: null };
      const { data: pays } = mainDb
        ? await mainDb.from("plan_payments").select("*").order("created_at", { ascending: false }).limit(200)
        : { data: [] };
      // แพ็กเกจต่อบัญชี (ผู้ใช้กำหนด 2026-12-04): 1 แถว = 1 บัญชีเจ้าของ (ทุกสาขาของบัญชีใช้แพ็กเกจเดียวกัน)
      const { data: owners } = mainDb ? await mainDb.from("user_profiles").select("*").or("role.eq.owner,role.is.null") : { data: [] };
      const accounts: any[] = [];
      for (const o of owners || []) {
        if (isReleasedDb(o.data_db)) continue;
        try {
          const st = await ownerAccountStatus(o);
          accounts.push({
            db: normalizeDbKey(o.data_db),
            ownerId: String(o.id),
            ownerName: String(o.full_name || ""),
            active: o.is_active === true,
            branches: st.branches.map((b: any) => ({ id: b.id, name: b.name })),
            branchLimit: st.account.branchLimit,
            plan: st.account.plan,
            period: st.account.period,
            expiresAt: st.account.expiresAt,
            updatedBy: st.account.updatedBy,
            locked: st.account.locked,
            trial: st.account.trial,
            graceUntil: st.account.graceUntil,
          });
        } catch {
          // ฐานของบัญชีนี้เชื่อมไม่ได้ — ข้าม
        }
      }
      const { key } = await resolveSlip2goKey();
      return NextResponse.json(
        {
          ok: true,
          config,
          slip2goReady: Boolean(key),
          // LINE OA ของ PAKDEE (เตือนต่ออายุ + รับสลิปในแชต — src/lib/system-line.ts)
          systemLine: await systemLineSummary(),
          systemWebhookUrl: await resolvePublicOrigin(req)
            .then((o) => (o ? `${o}/api/line/system-webhook` : ""))
            .catch(() => ""),
          needsSql: Boolean(subErr && /plan_subscriptions/.test(subErr.message)),
          accounts,
          payments: pays || [],
        },
        { headers: noStore }
      );
    }
    if (body.action === "systemLineSave") {
      const err = await saveSystemLine({ token: body.token, secret: body.secret, addFriendUrl: body.addFriendUrl });
      if (err) return NextResponse.json({ ok: false, error: err }, { status: 400, headers: noStore });
      return NextResponse.json({ ok: true }, { headers: noStore });
    }
    if (body.action === "billingSetConfig") {
      const err = await saveBillingConfig(body.config);
      if (err) return NextResponse.json({ ok: false, error: err }, { status: 400, headers: noStore });
      return NextResponse.json({ ok: true }, { headers: noStore });
    }
    if (body.action === "billingSetPlan") {
      const plan = String(body.plan || "");
      if (!["starter", "pro", "elite"].includes(plan)) {
        return NextResponse.json({ ok: false, error: "แพ็กเกจไม่ถูกต้อง" }, { status: 400, headers: noStore });
      }
      const expires = body.expiresAt ? new Date(`${body.expiresAt}T23:59:59+07:00`) : null;
      if (expires && Number.isNaN(expires.getTime())) {
        return NextResponse.json({ ok: false, error: "วันหมดอายุไม่ถูกต้อง" }, { status: 400, headers: noStore });
      }
      const err = await setAccountPlan({
        dbKey: String(body.db || MAIN_DB_KEY),
        accountId: String(body.ownerId || ""),
        plan: plan as any,
        // ไม่มีวันหมดอายุ / กำหนดวันเอง = manual · รายเดือน / รายปี = มีผ่อนผัน 7 วันก่อนล็อก (plan-rules.ts)
        period: expires && ["monthly", "yearly"].includes(body.period) ? body.period : "manual",
        expiresAt: expires,
        by: `dev ${body.__dev}`,
      });
      if (err) return NextResponse.json({ ok: false, error: err }, { status: 500, headers: noStore });
      return NextResponse.json({ ok: true }, { headers: noStore });
    }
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
    if (body.action === "resetDb") return await resetDatabase(body);
    if (body.action === "exportDb") return await exportDatabase(body);
    if (body.action === "setDbName") {
      const dbKey = String(body.db || "").trim();
      if (!listDatabases().some((d) => d.key === dbKey)) {
        return NextResponse.json({ ok: false, error: "ไม่พบฐานนี้" }, { status: 400, headers: noStore });
      }
      const field = body.field === "account" ? "account" : "name";
      const value = String(body.name ?? "").trim().slice(0, 100);
      if (field === "account" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        return NextResponse.json({ ok: false, error: "รูปแบบอีเมลไม่ถูกต้อง" }, { status: 400, headers: noStore });
      }
      const err = await setSystemSetting(field === "account" ? dbAccountSettingKey(dbKey) : dbNameSettingKey(dbKey), value);
      if (err) return NextResponse.json({ ok: false, error: err }, { status: 500, headers: noStore });
      return NextResponse.json({ ok: true }, { headers: noStore });
    }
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
