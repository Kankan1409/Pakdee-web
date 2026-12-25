import { supabase } from "@/lib/supabase";
import { effectiveOwner, getSessionUser } from "@/lib/branch-ownership";
import { getAuditPage, guessAuditPage } from "@/lib/audit-pages";

/**
 * บันทึกการใช้งานฝั่งลูกค้า (เจ้าของ / ผู้ดูแล) แบบเพิ่มได้อย่างเดียว — ตาราง audit_logs ในฐานของบัญชี
 * (docs/supabase_audit_logs.sql: หน้าเว็บ insert ได้อย่างเดียว → อ่าน/แก้/ลบ log จากหน้าเว็บไม่ได้)
 *
 * ต่างจาก activity_logs เดิม (เก็บแค่ 50 รายการในเครื่อง, ชื่อซ้ำ id ทับกันได้, โดนปุ่มรีเซ็ตระบบลบ):
 * - insert ตรงทุกครั้ง ไม่ทับ ไม่ตัด
 * - เก็บรหัสผู้ใช้ + บทบาท (owner = เจ้าของ / manager = ผู้จัดการ/ผู้ดูแล) + ค่าก่อน/หลังที่เปลี่ยน
 * - ไม่มี FK ไปที่สาขา → ลบสาขา/รีเซ็ตระบบแล้ว log ยังอยู่
 */

export interface AuditChange {
  field: string; // ชื่อช่อง (ไทย)
  from: unknown;
  to: unknown;
}

export interface AuditEntry {
  propertyId?: string;
  action: string; // CREATE / UPDATE / DELETE / SEND / PAYMENT / VERIFY / RESET
  entity: string; // SETTINGS / CONTRACT / ROOM / ...
  entityId?: string;
  description: string;
  changes?: AuditChange[];
}

const ROLE_TITLE: Record<string, string> = { owner: "เจ้าของ", manager: "ผู้จัดการ/ผู้ดูแล" };

/** เจ้าของสาขา (log จากระบบ/LINE ไม่มีคนล็อกอิน) — เก็บไว้ตอนเขียน ลบสาขาทีหลังก็ยังรู้ว่าเป็นของลูกค้าคนไหน */
async function branchOwnerId(propertyId?: string): Promise<string | null> {
  if (!propertyId) return null;
  const { data } = await supabase.from("properties").select("owner_id").eq("id", propertyId).maybeSingle();
  return data?.owner_id || null;
}

async function insertAuditRow(row: Record<string, unknown>): Promise<void> {
  let { error } = await supabase.from("audit_logs").insert(row);
  // ฐานที่ยังไม่ได้รัน docs/supabase_audit_logs_account_page.sql → เก็บแบบเดิม ไม่ให้ log หาย
  if (error && /'account_id'|'page'/.test(error.message)) {
    const legacy = { ...row };
    delete legacy.account_id;
    delete legacy.page;
    ({ error } = await supabase.from("audit_logs").insert(legacy));
  }
  if (error && !/audit_logs/.test(error.message)) console.warn("[audit-log] เขียน log ไม่ได้:", error.message);
}

/** บันทึก log (ไม่สำเร็จ = เตือนใน console ไม่ทำให้งานหลักล้ม) */
export async function writeAuditLog(entry: AuditEntry): Promise<void> {
  try {
    const user = typeof window !== "undefined" ? getSessionUser() : null;
    // dev เข้าบัญชีแทนลูกค้า (หน้าผู้ดูแลระบบ) → บันทึกว่าเป็น dev คนไหน ไม่ใช่ลูกค้าทำเอง
    const devName = String((user as any)?.impersonatedBy || "");
    const role = String((user as any)?.role || (user ? "owner" : "system"));
    const who = devName
      ? {
          user_name: `dev ${devName} (ในบัญชี ${(user as any)?.name || user?.id})`,
          user_role: "dev",
          user_role_title: `ผู้ดูแลระบบ ${devName} ทำแทน`,
        }
      : {
          user_name: (user as any)?.name || (user ? "ผู้ใช้งาน" : "ระบบอัตโนมัติ / LINE"),
          user_role: role,
          user_role_title: ROLE_TITLE[role] || (role === "system" ? "ระบบ" : role),
        };
    await insertAuditRow({
      // บัญชีเจ้าของ + หน้าที่ทำ → หน้าผู้ดูแลระบบแยก log ตามลูกค้า / ตามหน้าได้
      account_id: effectiveOwner(user)?.id || (await branchOwnerId(entry.propertyId)),
      page: getAuditPage() || guessAuditPage(entry.entity, entry.description) || null,
      property_id: entry.propertyId || null,
      user_id: user?.id || null,
      ...who,
      action: entry.action.slice(0, 20),
      entity: entry.entity.slice(0, 30),
      entity_id: entry.entityId || null,
      description: entry.description,
      changes: entry.changes && entry.changes.length ? entry.changes : null,
    });
  } catch (e: any) {
    console.warn("[audit-log] เขียน log ไม่ได้:", e?.message);
  }
}

/** เทียบค่าก่อน/หลัง เฉพาะช่องที่ระบุ — ช่องลับแสดงแค่ "เปลี่ยน" */
export function diffFields(
  before: Record<string, any> | null | undefined,
  after: Record<string, any>,
  labels: Record<string, string>,
  secretFields: string[] = []
): AuditChange[] {
  const out: AuditChange[] = [];
  const norm = (v: any) => (v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
  for (const key of Object.keys(after)) {
    if (!(key in labels)) continue;
    const a = norm(before?.[key]);
    const b = norm(after[key]);
    if (a === b) continue;
    if (secretFields.includes(key)) {
      out.push({ field: labels[key], from: a ? "(มีค่า)" : "(ว่าง)", to: b ? "(ตั้งค่าใหม่)" : "(ลบ)" });
      continue;
    }
    // รายการ / ชุดค่า (ประเภทห้อง, ข้อสัญญา, ค่าใช้จ่ายเพิ่ม, ตั้งค่าแจ้งเตือน ...) → แยกเป็นทีละช่อง อ่านง่าย ไม่โชว์ JSON
    const structured = describeStructuredChange(labels[key], before?.[key], after[key]);
    if (structured) {
      out.push(...structured);
      continue;
    }
    out.push({ field: labels[key], from: clip(readableValue(before?.[key])), to: clip(readableValue(after[key])) });
  }
  return out;
}

const clip = (s: string) => (s.length > 300 ? `${s.slice(0, 300)}…` : s);

/** ชื่อช่องย่อยในรายการ (ประเภทห้อง, ข้อสัญญา, ค่าใช้จ่ายเพิ่ม, ตั้งค่าแจ้งเตือน) */
const SUB_LABELS: Record<string, string> = {
  name: "ชื่อ",
  monthlyRate: "ค่าเช่า/เดือน",
  dailyRate: "ค่าเช่า/วัน",
  description: "รายละเอียด",
  isDefault: "เป็นค่าเริ่มต้น",
  amount: "จำนวนเงิน",
  isEnabled: "เปิดใช้",
  title: "หัวข้อ",
  content: "เนื้อหา",
  sendNewBill: "ส่งบิลเข้า LINE ทันที",
  remindBeforeEnabled: "เตือนก่อนครบกำหนด",
  remindBeforeDays: "เตือนก่อนกี่วัน",
  remindOverdueEnabled: "เตือนหลังเลยกำหนด",
  remindOverdueEveryDays: "เตือนซ้ำทุกกี่วัน",
  remindOverdueMaxTimes: "เตือนสูงสุดกี่ครั้ง",
  sendTime: "เวลาส่ง",
  notifyRepairUpdates: "แจ้งความคืบหน้างานซ่อม",
};

/** ค่าที่คนอ่านเข้าใจ: ใช่/ไม่ใช่, ตัวเลขมีคอมมา, รายการคั่นด้วยจุลภาค (ไม่โชว์ JSON) */
export function readableValue(v: any): string {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v === "boolean") return v ? "ใช่" : "ไม่ใช่";
  if (typeof v === "number") return v.toLocaleString("th-TH");
  if (Array.isArray(v)) {
    if (v.every((x) => x === null || typeof x !== "object")) return v.map(readableValue).join(", ");
    return v.map((x) => itemName(x)).join(", ");
  }
  if (typeof v === "object") {
    return Object.entries(v)
      .map(([k, x]) => `${SUB_LABELS[k] || k}: ${readableValue(x)}`)
      .join(" · ");
  }
  return String(v);
}

const itemName = (x: any) => String(x?.name || x?.title || x?.label || x?.id || readableValue(x));
const itemKey = (x: any, i: number) => String(x?.id ?? x?.name ?? x?.title ?? i);

function describeStructuredChange(label: string, before: any, after: any): AuditChange[] | null {
  const isObjArray = (v: any) => Array.isArray(v) && v.some((x) => x && typeof x === "object");
  // รายการของออบเจกต์ เช่น ประเภทห้อง: เพิ่ม / ลบ / แก้ทีละช่องของแต่ละรายการ
  if (isObjArray(before) || isObjArray(after)) {
    const a: any[] = Array.isArray(before) ? before : [];
    const b: any[] = Array.isArray(after) ? after : [];
    const out: AuditChange[] = [];
    const aMap = new Map(a.map((x, i) => [itemKey(x, i), x]));
    const bMap = new Map(b.map((x, i) => [itemKey(x, i), x]));
    for (const [k, x] of bMap) {
      const old = aMap.get(k);
      if (!old) {
        out.push({ field: `${label} · เพิ่ม "${itemName(x)}"`, from: "", to: summarizeItem(x) });
        continue;
      }
      for (const sub of Array.from(new Set([...Object.keys(old), ...Object.keys(x)]))) {
        if (sub === "id") continue;
        if (JSON.stringify(old[sub] ?? null) === JSON.stringify(x[sub] ?? null)) continue;
        out.push({
          field: `${label} · ${itemName(old)} · ${SUB_LABELS[sub] || sub}`,
          from: clip(readableValue(old[sub])),
          to: clip(readableValue(x[sub])),
        });
      }
    }
    for (const [k, x] of aMap) {
      if (!bMap.has(k)) out.push({ field: `${label} · ลบ "${itemName(x)}"`, from: summarizeItem(x), to: "" });
    }
    return out;
  }
  // ชุดค่า เช่น ตั้งค่าแจ้งเตือน: บอกเฉพาะช่องย่อยที่เปลี่ยน
  const isObj = (v: any) => v && typeof v === "object" && !Array.isArray(v);
  if (isObj(before) || isObj(after)) {
    const a = isObj(before) ? before : {};
    const b = isObj(after) ? after : {};
    const out: AuditChange[] = [];
    for (const sub of Array.from(new Set([...Object.keys(a), ...Object.keys(b)]))) {
      if (JSON.stringify(a[sub] ?? null) === JSON.stringify(b[sub] ?? null)) continue;
      out.push({ field: `${label} · ${SUB_LABELS[sub] || sub}`, from: clip(readableValue(a[sub])), to: clip(readableValue(b[sub])) });
    }
    return out;
  }
  // รายการข้อความ เช่น กฎเพิ่มเติม: บอกว่าเพิ่ม/ลบข้อไหน
  if (Array.isArray(before) || Array.isArray(after)) {
    const a = (Array.isArray(before) ? before : []).map(String);
    const b = (Array.isArray(after) ? after : []).map(String);
    const out: AuditChange[] = [];
    for (const x of b) if (!a.includes(x)) out.push({ field: `${label} · เพิ่ม`, from: "", to: clip(x) });
    for (const x of a) if (!b.includes(x)) out.push({ field: `${label} · ลบ`, from: clip(x), to: "" });
    return out;
  }
  return null;
}

/** log เก่าที่เก็บค่าเป็น JSON → แตกเป็นช่องที่อ่านง่ายตอนแสดง (log ใหม่แตกไว้แล้วตั้งแต่ตอนบันทึก) */
export function expandChange(c: AuditChange): AuditChange[] {
  let truncated = false;
  const parse = (v: unknown) => {
    const s = typeof v === "string" ? v.trim() : "";
    if (!s || !/^[[{]/.test(s)) return undefined;
    try {
      return JSON.parse(s);
    } catch {
      // log เก่าถูกตัดท้ายที่ 300 ตัว → ดึงเฉพาะรายการ {...} ที่ยังครบ
      if (!s.startsWith("[")) return undefined;
      truncated = true;
      const items: any[] = [];
      for (const m of s.match(/\{[^{}]*\}/g) || []) {
        try {
          items.push(JSON.parse(m));
        } catch {}
      }
      return items.length ? items : undefined;
    }
  };
  const a = parse(c.from);
  const b = parse(c.to);
  if (a === undefined && b === undefined) return [c];
  if (truncated && Array.isArray(a) && Array.isArray(b)) {
    // ข้อมูลไม่ครบ: เทียบเฉพาะรายการที่มีทั้งก่อน/หลัง (ไม่สรุปว่าเพิ่ม/ลบ เพราะส่วนที่ถูกตัดไม่รู้)
    const keys = new Set(b.map((x, i) => itemKey(x, i)));
    const both = a.filter((x, i) => keys.has(itemKey(x, i)));
    const bothKeys = new Set(both.map((x, i) => itemKey(x, i)));
    const changes = describeStructuredChange(
      c.field,
      both,
      b.filter((x, i) => bothKeys.has(itemKey(x, i)))
    );
    return changes && changes.length ? changes : [c];
  }
  return describeStructuredChange(c.field, a, b) || [c];
}

function summarizeItem(x: any): string {
  if (!x || typeof x !== "object") return readableValue(x);
  return Object.entries(x)
    .filter(([k, v]) => k !== "id" && k !== "name" && k !== "title" && v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${SUB_LABELS[k] || k}: ${readableValue(v)}`)
    .join(" · ");
}

/** ชื่อช่องในหน้าตั้งค่าหอพักสาขา (Branch Settings) */
export const BRANCH_SETTING_LABELS: Record<string, string> = {
  branchName: "ชื่อสาขา",
  address: "ที่อยู่",
  phone: "เบอร์โทรหอพัก",
  ownerName: "ชื่อเจ้าของ",
  ownerPhone: "เบอร์เจ้าของ",
  taxId: "เลขผู้เสียภาษี",
  waterRate: "ค่าน้ำ/หน่วย",
  electricRate: "ค่าไฟ/หน่วย",
  useMinWater: "ใช้ค่าน้ำขั้นต่ำ",
  minWaterUnits: "หน่วยน้ำขั้นต่ำ",
  minWaterFee: "ค่าน้ำขั้นต่ำ",
  useMinElectric: "ใช้ค่าไฟขั้นต่ำ",
  minElectricUnits: "หน่วยไฟขั้นต่ำ",
  minElectricFee: "ค่าไฟขั้นต่ำ",
  commonFee: "ค่าส่วนกลาง",
  internetFee: "ค่าอินเทอร์เน็ต",
  parkingFee: "ค่าที่จอดรถ",
  billCycleDay: "วันออกบิล",
  billDueDay: "วันครบกำหนดชำระ",
  lateFeePerDay: "ค่าปรับต่อวัน",
  bankName: "ธนาคาร",
  bankAccountNumber: "เลขบัญชี",
  bankAccountName: "ชื่อบัญชี",
  promptpayNumber: "พร้อมเพย์",
  promptpayName: "ชื่อพร้อมเพย์",
  contractTerms: "ข้อสัญญา",
  roomTypes: "ประเภทห้อง/ราคา",
  notificationSettings: "ตั้งค่าแจ้งเตือน",
  signatureUrl: "ลายเซ็นเจ้าของ",
  stampUrl: "ตราประทับ",
  lineChannelAccessToken: "LINE Channel Access Token",
  lineChannelSecret: "LINE Channel Secret",
};
export const BRANCH_SECRET_FIELDS = ["lineChannelAccessToken", "lineChannelSecret", "signatureUrl", "stampUrl"];

/** ชื่อช่องในสัญญาเช่า (ใช้ตอนสร้างฉบับแก้ไข) */
export const CONTRACT_LABELS: Record<string, string> = {
  tenantName: "ชื่อผู้เช่า",
  tenantPhone: "เบอร์ผู้เช่า",
  roomNumber: "ห้อง",
  startDate: "วันเริ่มสัญญา",
  endDate: "วันสิ้นสุดสัญญา",
  monthlyRent: "ค่าเช่า/เดือน",
  depositAmount: "เงินมัดจำ",
  advanceRent: "ค่าเช่าล่วงหน้า",
  hasTv: "เช่าทีวี",
  tvRentalFee: "ค่าเช่าทีวี",
  hasFridge: "เช่าตู้เย็น",
  fridgeRentalFee: "ค่าเช่าตู้เย็น",
  hasCommonFee: "เก็บค่าส่วนกลาง",
  commonFee: "ค่าส่วนกลาง",
  hasWifi: "ใช้ WiFi",
  wifiFee: "ค่า WiFi",
  hasParking: "ที่จอดรถ",
  parkingFee: "ค่าที่จอดรถ",
  additionalFees: "ค่าใช้จ่ายเพิ่มเติม",
  paymentDueDay: "วันครบกำหนดชำระ",
  lateFeePerDay: "ค่าปรับต่อวัน",
  electricalEquipmentFee: "ค่าเครื่องใช้ไฟฟ้า",
  furnitureFee: "ค่าเฟอร์นิเจอร์",
  isContinuous: "ต่อสัญญาอัตโนมัติ",
  noticeDays: "แจ้งล่วงหน้า (วัน)",
  depositRefundDays: "คืนมัดจำภายใน (วัน)",
  overdueGraceDays: "ผ่อนผันค้างชำระ (วัน)",
  allowPets: "อนุญาตสัตว์เลี้ยง",
  noSmoking: "ห้ามสูบบุหรี่",
  additionalRules: "กฎเพิ่มเติม",
  clauses: "ข้อสัญญา",
  terms: "เงื่อนไข",
};

/** ชื่อช่องในใบแจ้งซ่อม (ไม่รวมค่าใช้จ่าย — เรื่องเงินไม่เก็บ log) */
export const REPAIR_LABELS: Record<string, string> = {
  title: "อะไรเสีย",
  description: "อาการ",
  category: "หมวด",
  priority: "ความเร่งด่วน",
  status: "สถานะ",
  technicianName: "ช่าง",
  technicianPhone: "เบอร์ช่าง",
  appointmentAt: "วันนัดซ่อม",
  workNotes: "รายละเอียดสำหรับช่าง",
};

/** อ่าน log ของสาขา (ล่าสุดก่อน) — ตารางยังไม่มี = needsSql */
export async function readAuditLogs(
  propertyIds: string[],
  limit = 500
): Promise<{ logs: any[]; needsSql: boolean; error?: string }> {
  let q = supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(limit);
  if (propertyIds.length) q = q.in("property_id", propertyIds);
  const { data, error } = await q;
  if (error) {
    const needsSql = /audit_logs/.test(error.message);
    return { logs: [], needsSql, error: needsSql ? undefined : error.message };
  }
  return { logs: data || [], needsSql: false };
}
