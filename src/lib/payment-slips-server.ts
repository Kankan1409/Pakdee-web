import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual, createHash } from "node:crypto";
import { toUuid } from "@/lib/supabase-relational";
import { validateImageSignature } from "@/lib/slip-verification";
import { isUnclaimedBranch, userOwnsBranch } from "@/lib/branch-ownership";
import { parseStaffTags, staffCanOpenTab } from "@/lib/staff";
import { accountSecretMatches, IMPERSONATION_PREFIX } from "@/lib/impersonation";
import { MAIN_DB_KEY, currentDbKey, getDbConfig, normalizeDbKey, serviceKeyFor } from "@/lib/db-registry";

export class SlipError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

function serviceDatabase(dbKey: string) {
  const key = serviceKeyFor(dbKey);
  const url = getDbConfig(dbKey).url;
  if (!key || !url) throw new SlipError("ยังไม่ได้ตั้งค่าการเชื่อมต่อฐานข้อมูลสลิปฝั่งเซิร์ฟเวอร์", 503);
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** ฐานข้อมูลหอของคำขอนี้ (service role — ข้าม RLS) */
export function slipDatabase() {
  return serviceDatabase(currentDbKey());
}

/** ฐานหลัก: บัญชีผู้ใช้ทุกคน (user_profiles) อยู่ที่นี่ */
function accountsDatabase() {
  return serviceDatabase(MAIN_DB_KEY);
}

// Validate the existing account credentials on the server. Never trust client roles.
// tabs = หน้าที่ใช้คำสั่งนี้ได้: ผู้ดูแลต้องเข้าได้อย่างน้อย 1 หน้า (เดิมสิทธิ์หน้ากันแค่ในเบราว์เซอร์)
export async function authorizeSlipRequest(request: Request, propertyId: string, tabs?: string[]) {
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Basic ")) throw new SlipError("กรุณาเข้าสู่ระบบใหม่", 401);
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const split = decoded.indexOf(":");
  const userId = decoded.slice(0, split);
  const password = decoded.slice(split + 1);
  if (split < 1 || !password || !propertyId) throw new SlipError("ข้อมูลเข้าสู่ระบบไม่ถูกต้อง", 401);
  const db = slipDatabase();
  // select("*"): ฐานหลักที่ยังไม่ได้รัน docs/supabase_multi_database.sql ไม่มีคอลัมน์ data_db
  const { data: user, error } = await accountsDatabase().from("user_profiles")
    .select("*").eq("id", userId).maybeSingle();
  if (error) throw new SlipError("ตรวจสอบบัญชีไม่สำเร็จ", 503);
  const tags: string[] = Array.isArray(user?.assigned_branch_ids) ? user.assigned_branch_ids : [];
  const expected = tags.find(tag => tag.startsWith("pwd:"))?.slice(4) || "";
  // รหัสผ่านจริง หรือ กุญแจชั่วคราวที่ dev ได้จากหน้าผู้ดูแลระบบ (src/lib/impersonation.ts)
  // dev เข้าแทนได้แม้บัญชีถูกปิด (เข้าไปแก้ปัญหาให้ลูกค้า)
  const isDev = password.startsWith(IMPERSONATION_PREFIX);
  if (!user || (!user.is_active && !isDev) || !accountSecretMatches(String(user.id), expected, password)) {
    throw new SlipError("บัญชีหรือรหัสผ่านไม่ถูกต้อง", 401);
  }
  // บัญชีใช้ได้เฉพาะฐานของตัวเอง (กันส่ง header x-pakdee-db เป็นฐานของคนอื่น)
  if (normalizeDbKey(user.data_db) !== currentDbKey()) throw new SlipError("ไม่มีสิทธิ์เข้าถึงฐานข้อมูลนี้", 403);

  const { data: rows, error: propertyError } = await db.from("properties").select("*");
  if (propertyError) throw new SlipError("ตรวจสอบสิทธิ์สาขาไม่สำเร็จ", 503);
  let properties: any[] = [];
  if (Array.isArray(rows)) {
    properties = rows[0]?.value && Array.isArray(rows[0].value) ? rows[0].value : rows;
  }
  const property = properties.find((p: { id: string }) => p.id === propertyId || p.id === toUuid(propertyId));
  // แถวจากฐานข้อมูลเป็น snake_case (owner_id / owner_phone) — เดิมอ่าน property.ownerId ซึ่งไม่มีอยู่จริง
  // จึงผ่านได้เฉพาะเมื่อเบอร์ติดต่อของสาขาบังเอิญตรงกับเบอร์บัญชี (สาขาใหม่ได้ 403)
  // ใช้กฎเดียวกับหน้าเว็บ (src/lib/branch-ownership.ts): owner_id ตรงกับบัญชี หรือ owner_phone ตรงกับเบอร์บัญชี
  // สาขาเก่าที่ยังไม่มีเจ้าของ: เจ้าของหอทุกบัญชีเข้าได้เหมือนหน้าเว็บ (จนกว่าจะกด "เป็นสาขาของฉัน")
  const branchOwner = property
    ? { ownerId: property.owner_id ?? property.ownerId, ownerPhone: property.owner_phone ?? property.ownerPhone }
    : null;
  const owned = Boolean(property) && user.role === "owner" &&
    (userOwnsBranch(branchOwner, { id: String(user.id), phone: user.phone }) || isUnclaimedBranch(branchOwner));
  // ผู้ดูแล (src/lib/staff.ts): สาขาต้องเป็นของเจ้าของที่สร้างบัญชีผู้ดูแล + อยู่ในรายการที่ดูแล ("all" = ทุกสาขา)
  let assigned = false;
  if (property && user.role === "manager") {
    const staff = parseStaffTags(tags);
    const { data: owner } = staff.ownerId
      ? await accountsDatabase().from("user_profiles").select("id, phone, is_active").eq("id", staff.ownerId).maybeSingle()
      : { data: null as any };
    assigned =
      Boolean(owner?.is_active) &&
      userOwnsBranch(branchOwner, { id: String(owner.id), phone: owner.phone }) &&
      (staff.branches.includes("all") || staff.branches.includes(propertyId) || staff.branches.includes(toUuid(propertyId)));
  }
  if (!owned && !assigned) throw new SlipError("ไม่มีสิทธิ์เข้าถึงสลิปของสาขานี้", 403);
  if (assigned && tabs && !tabs.some((tab) => staffCanOpenTab(parseStaffTags(tags).pages, tab))) {
    throw new SlipError("บัญชีผู้ดูแลนี้ไม่มีสิทธิ์ใช้งานหน้านี้ กรุณาติดต่อเจ้าของหอ", 403);
  }
  return { db, propertyUuid: toUuid(propertyId) };
}

/** หน้าที่ส่งบิล/ใบเสร็จเข้า LINE ได้ (ปุ่มอยู่ในหน้าเหล่านี้ + หน้าต่างรายละเอียดห้อง) */
export const BILL_TABS = ["dashboard", "room-grid", "meter", "invoices", "slips", "receipts"];

export function decodeSlipImage(value: string): Buffer {
  if (typeof value !== "string" || !/^\\x(?:[0-9a-f]{2})+$/i.test(value)) {
    throw new SlipError("ข้อมูลรูปสลิปไม่สมบูรณ์", 422);
  }
  return Buffer.from(value.slice(2), "hex");
}

export async function savePaymentSlip(propertyId: string, invoiceNumber: string, image: Buffer, filename?: string) {
  if (image.length > 10 * 1024 * 1024) throw new SlipError("รูปสลิปต้องมีขนาดไม่เกิน 10 MB", 413);
  const signature = validateImageSignature(image);
  if (!signature.isValid || !signature.format) throw new SlipError(signature.error || "รูปสลิปไม่ถูกต้อง");
  const db = slipDatabase();
  const propertyUuid = toUuid(propertyId);
  // Branch ownership: invoices.property_id (buildings table removed 2026-11-12).
  // Invoice numbers repeat between branches (both can have INV-202611-A1), so filter by branch too.
  const { data: branchInvoice, error } = await db.from("invoices")
    .select("id")
    .eq("invoice_number", invoiceNumber)
    .eq("property_id", propertyUuid)
    .limit(1);
  if (error) throw new SlipError("โหลดข้อมูลบิลจากฐานข้อมูลไม่สำเร็จ", 503);
  const invoice: { id: string } | null = branchInvoice?.[0] ? { id: String(branchInvoice[0].id) } : null;
  if (!invoice) throw new SlipError("ยังไม่พบบิลนี้ในฐานข้อมูลของสาขา กรุณาซิงก์บิลก่อนส่งสลิป", 404);
  const hex = `\\x${image.toString("hex")}`;
  // A retry of the same image for the same invoice reuses the stored submission.
  const { data: existing, error: duplicateError } = await db.from("payment_slips").select("id")
    .eq("invoice_id", invoice.id).eq("image_sha256", createHash("sha256").update(image).digest("hex")).limit(1);
  if (duplicateError) throw new SlipError("ตรวจข้อมูลสลิปเดิมไม่สำเร็จ", 503);
  if (existing?.[0]) return existing[0].id as string;
  const { data, error: insertError } = await db.from("payment_slips").insert({
    property_id: propertyUuid, invoice_id: invoice.id, image_data: hex,
    mime_type: `image/${signature.format}`, original_filename: filename || null,
    verification_status: "pending",
  }).select("id").single();
  if (insertError) throw new SlipError("บันทึกรูปสลิปลงฐานข้อมูลไม่สำเร็จ กรุณาลองใหม่", 503);
  return data.id as string;
}
