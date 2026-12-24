import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getDbConfig, isReleasedDb, MAIN_DB_KEY, normalizeDbKey, serviceKeyFor } from "@/lib/db-registry";
import { ALL_BRANCHES, buildStaffTags, parseStaffTags, STAFF_ACTIONS, STAFF_PAGE_IDS, STAFF_ROLE, staffQuotaError } from "@/lib/staff";
import { accountSecretMatches, IMPERSONATION_PREFIX } from "@/lib/impersonation";
import { hashPassword } from "@/lib/password";

export const runtime = "nodejs";

/**
 * บัญชีผู้ดูแล (src/lib/staff.ts) — เจ้าของหอสร้าง/แก้/ปิดบัญชีผู้ดูแลของตัวเอง
 * ยืนยันตัวตนด้วย Basic <รหัสบัญชี>:<รหัสผ่าน> แบบเดียวกับ /api/payment-slips (ไม่เชื่อ role จากเบราว์เซอร์)
 * - list / create / update : เจ้าของเท่านั้น
 * - addMyBranch            : ผู้ดูแลเพิ่มสาขาที่ตัวเองเพิ่งสร้าง (ต้องเป็นสาขาของเจ้าของ)
 * ไม่ส่งรหัสผ่านผู้ดูแลกลับไปที่เบราว์เซอร์เด็ดขาด
 */

const noStore = { "Cache-Control": "no-store" };
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: noStore });

function service(dbKey: string) {
  const url = getDbConfig(dbKey).url;
  const key = serviceKeyFor(dbKey);
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const cleanPhone = (v: unknown) => String(v || "").replace(/[-\s]/g, "").trim();

async function authenticate(req: NextRequest) {
  const header = req.headers.get("authorization") || "";
  if (!header.startsWith("Basic ")) return null;
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const split = decoded.indexOf(":");
  if (split < 1) return null;
  const userId = decoded.slice(0, split);
  const password = decoded.slice(split + 1);
  const main = service(MAIN_DB_KEY);
  if (!main) return null;
  const { data: user } = await main.from("user_profiles").select("*").eq("id", userId).maybeSingle();
  if (!user || isReleasedDb(user.data_db)) return null;
  // รหัสผ่านจริง หรือ กุญแจชั่วคราวของ dev (src/lib/impersonation.ts — dev เข้าได้แม้บัญชีถูกปิด)
  if (user.is_active !== true && !password.startsWith(IMPERSONATION_PREFIX)) return null;
  if (!accountSecretMatches(String(user.id), parseStaffTags(user.assigned_branch_ids).password, password)) return null;
  return { user, main };
}

/** สาขาของเจ้าของในฐานข้อมูลของเจ้าของ */
async function ownerBranches(owner: any): Promise<{ id: string; name: string; plan: string }[]> {
  const db = service(normalizeDbKey(owner.data_db));
  if (!db) return [];
  const { data } = await db.from("properties").select("*").eq("owner_id", owner.id);
  return (data || []).map((p: any) => ({ id: String(p.id), name: String(p.name || ""), plan: String(p.plan || "pro").toLowerCase() }));
}

function publicStaff(row: any) {
  const t = parseStaffTags(row.assigned_branch_ids);
  return {
    id: row.id,
    name: row.full_name,
    phone: row.phone || "",
    active: row.is_active === true,
    branches: t.branches,
    pages: t.pages, // null = ทุกหน้า
    perms: t.perms || [],
    createdAt: row.created_at || "",
  };
}

export async function POST(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) {
    await new Promise((r) => setTimeout(r, 500));
    return fail("กรุณาเข้าสู่ระบบใหม่", 401);
  }
  const { user, main } = auth;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");

  try {
    // ---------- ผู้ดูแล: เพิ่มสาขาที่เพิ่งสร้างเข้ารายการของตัวเอง ----------
    if (action === "addMyBranch") {
      if (user.role !== STAFF_ROLE) return fail("ใช้ได้เฉพาะบัญชีผู้ดูแล", 403);
      const tags = parseStaffTags(user.assigned_branch_ids);
      const { data: owner } = await main.from("user_profiles").select("*").eq("id", tags.ownerId).maybeSingle();
      if (!owner) return fail("ไม่พบบัญชีเจ้าของ", 404);
      const propertyId = String(body.propertyId || "").trim();
      const mine = await ownerBranches(owner);
      if (!mine.some((b) => b.id === propertyId)) return fail("สาขานี้ไม่ใช่ของเจ้าของบัญชีนี้", 403);
      if (tags.branches.includes(ALL_BRANCHES) || tags.branches.includes(propertyId)) {
        return NextResponse.json({ ok: true, branches: tags.branches }, { headers: noStore });
      }
      const next = { ...tags, branches: [...tags.branches, propertyId] };
      const { error } = await main
        .from("user_profiles")
        .update({ assigned_branch_ids: buildStaffTags(next), updated_at: new Date().toISOString() })
        .eq("id", user.id);
      if (error) return fail(error.message, 500);
      return NextResponse.json({ ok: true, branches: next.branches }, { headers: noStore });
    }

    // ---------- ด้านล่าง: เจ้าของเท่านั้น ----------
    if ((user.role || "owner") !== "owner") return fail("จัดการบัญชีผู้ดูแลได้เฉพาะเจ้าของหอ", 403);
    const branches = await ownerBranches(user);

    const { data: rows } = await main.from("user_profiles").select("*").eq("role", STAFF_ROLE);
    const myStaff = (rows || []).filter((r: any) => parseStaffTags(r.assigned_branch_ids).ownerId === user.id);

    // โควตาผู้ดูแลตามแพ็กเกจของสาขา (src/lib/staff.ts) — เทียบกับผู้ดูแลคนอื่นที่เปิดใช้งาน
    const quotaError = (exceptId: string | null, branchesWanted: string[]) =>
      staffQuotaError(
        branches,
        myStaff
          .filter((r: any) => r.is_active === true && String(r.id) !== String(exceptId))
          .map((r: any) => ({ name: String(r.full_name || r.id), branches: parseStaffTags(r.assigned_branch_ids).branches })),
        branchesWanted
      );

    if (action === "list") {
      return NextResponse.json({ ok: true, staff: myStaff.map(publicStaff), branches }, { headers: noStore });
    }

    const pickBranches = (v: unknown): string[] | string => {
      const list = Array.isArray(v) ? v.map((x) => String(x)) : [];
      if (list.includes(ALL_BRANCHES)) return [ALL_BRANCHES];
      if (list.length === 0) return "เลือกสาขาที่ให้ผู้ดูแลดูแลอย่างน้อย 1 สาขา";
      const bad = list.filter((id) => !branches.some((b) => b.id === id));
      if (bad.length) return `สาขาไม่ถูกต้อง: ${bad.join(", ")}`;
      return list;
    };

    // หน้าที่ให้เข้า / สิทธิ์เพิ่มเติม (ผู้ใช้ขอ 2026-12-04)
    const pickPages = (v: unknown): string[] | string => {
      const list = Array.isArray(v) ? v.map((x) => String(x)).filter((x) => STAFF_PAGE_IDS.includes(x)) : [];
      if (list.length === 0) return "เลือกหน้าที่ให้ผู้ดูแลเข้าได้อย่างน้อย 1 หน้า";
      return list;
    };
    const pickPerms = (v: unknown): string[] =>
      Array.isArray(v) ? v.map((x) => String(x)).filter((x) => STAFF_ACTIONS.some((a) => a.id === x)) : [];

    if (action === "create") {
      const name = String(body.name || "").trim();
      const phone = cleanPhone(body.phone);
      const password = String(body.password || "");
      if (!name) return fail("กรุณากรอกชื่อผู้ดูแล");
      if (!/^0[689]\d{8}$/.test(phone)) return fail("เบอร์โทรต้องเป็นเบอร์มือถือ 10 หลัก ขึ้นต้นด้วย 06, 08 หรือ 09");
      if (password.length < 6) return fail("รหัสผ่านต้องยาวอย่างน้อย 6 ตัว");
      const picked = pickBranches(body.branches);
      if (typeof picked === "string") return fail(picked);
      const qErr = quotaError(null, picked);
      if (qErr) return fail(qErr);
      const pages = pickPages(body.pages);
      if (typeof pages === "string") return fail(pages);

      const { data: all } = await main.from("user_profiles").select("id, phone, email");
      const email = `${phone}@pakdee.com`;
      if ((all || []).some((u: any) => cleanPhone(u.phone) === phone || String(u.email || "").toLowerCase() === email)) {
        return fail("เบอร์นี้มีบัญชีในระบบแล้ว ใช้เบอร์อื่น");
      }
      const nums = (all || []).map((u: any) => parseInt(String(u.id || "").match(/^U(\d+)$/i)?.[1] || "0", 10));
      const id = `U${String(Math.max(0, ...nums) + 1).padStart(4, "0")}`;
      const { error } = await main.from("user_profiles").insert({
        id,
        full_name: name,
        phone,
        email,
        role: STAFF_ROLE,
        is_active: true,
        assigned_branch_ids: buildStaffTags({ ownerId: user.id, password: hashPassword(password), branches: picked, pages, perms: pickPerms(body.perms) }),
        // ผู้ดูแลใช้ฐานข้อมูลเดียวกับเจ้าของ
        data_db: user.data_db || null,
      });
      if (error) return fail(error.message, 500);
      return NextResponse.json({ ok: true, id }, { headers: noStore });
    }

    if (action === "update") {
      const target = myStaff.find((r: any) => String(r.id) === String(body.staffId));
      if (!target) return fail("ไม่พบบัญชีผู้ดูแลนี้", 404);
      const tags = parseStaffTags(target.assigned_branch_ids);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.name !== undefined) {
        const name = String(body.name || "").trim();
        if (!name) return fail("กรุณากรอกชื่อผู้ดูแล");
        patch.full_name = name;
      }
      if (body.branches !== undefined) {
        const picked = pickBranches(body.branches);
        if (typeof picked === "string") return fail(picked);
        tags.branches = picked;
      }
      if (body.pages !== undefined) {
        const pages = pickPages(body.pages);
        if (typeof pages === "string") return fail(pages);
        tags.pages = pages;
      }
      if (body.perms !== undefined) tags.perms = pickPerms(body.perms);
      if (body.password !== undefined && String(body.password) !== "") {
        if (String(body.password).length < 6) return fail("รหัสผ่านต้องยาวอย่างน้อย 6 ตัว");
        tags.password = hashPassword(String(body.password));
      }
      patch.assigned_branch_ids = buildStaffTags(tags);
      if (body.active !== undefined) patch.is_active = Boolean(body.active);
      // ยังเปิดใช้งาน (หรือกำลังเปิดคืน) → ต้องไม่เกินโควตาแพ็กเกจ
      const willBeActive = body.active !== undefined ? Boolean(body.active) : target.is_active === true;
      if (willBeActive && (body.branches !== undefined || (body.active === true && target.is_active !== true))) {
        const qErr = quotaError(String(target.id), tags.branches);
        if (qErr) return fail(qErr);
      }
      const { error } = await main.from("user_profiles").update(patch).eq("id", target.id);
      if (error) return fail(error.message, 500);
      return NextResponse.json({ ok: true }, { headers: noStore });
    }

    return fail("action ไม่ถูกต้อง");
  } catch (e: any) {
    return fail(e?.message || "เกิดข้อผิดพลาด", 500);
  }
}
