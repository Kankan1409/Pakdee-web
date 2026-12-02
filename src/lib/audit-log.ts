import { supabase } from "@/lib/supabase";
import { getSessionUser } from "@/lib/branch-ownership";

/**
 * บันทึกการใช้งานฝั่งลูกค้า (เจ้าของ / ลูกน้อง) แบบเพิ่มได้อย่างเดียว — ตาราง audit_logs ในฐานของบัญชี
 * (docs/supabase_audit_logs.sql: RLS ให้ insert/select ได้ แต่ update/delete ไม่ได้ → แก้/ลบ log จากหน้าเว็บไม่ได้)
 *
 * ต่างจาก activity_logs เดิม (เก็บแค่ 50 รายการในเครื่อง, ชื่อซ้ำ id ทับกันได้, โดนปุ่มรีเซ็ตระบบลบ):
 * - insert ตรงทุกครั้ง ไม่ทับ ไม่ตัด
 * - เก็บรหัสผู้ใช้ + บทบาท (owner = เจ้าของ / manager = ผู้จัดการ/ลูกน้อง) + ค่าก่อน/หลังที่เปลี่ยน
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

const ROLE_TITLE: Record<string, string> = { owner: "เจ้าของ", manager: "ผู้จัดการ/ลูกน้อง" };

/** บันทึก log (ไม่สำเร็จ = เตือนใน console ไม่ทำให้งานหลักล้ม) */
export async function writeAuditLog(entry: AuditEntry): Promise<void> {
  try {
    const user = typeof window !== "undefined" ? getSessionUser() : null;
    const role = String((user as any)?.role || (user ? "owner" : "system"));
    const { error } = await supabase.from("audit_logs").insert({
      property_id: entry.propertyId || null,
      user_id: user?.id || null,
      user_name: (user as any)?.name || (user ? "ผู้ใช้งาน" : "ระบบอัตโนมัติ / LINE"),
      user_role: role,
      user_role_title: ROLE_TITLE[role] || (role === "system" ? "ระบบ" : role),
      action: entry.action.slice(0, 20),
      entity: entry.entity.slice(0, 30),
      entity_id: entry.entityId || null,
      description: entry.description,
      changes: entry.changes && entry.changes.length ? entry.changes : null,
    });
    if (error && !/audit_logs/.test(error.message)) console.warn("[audit-log] เขียน log ไม่ได้:", error.message);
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
    } else {
      const clip = (s: string) => (s.length > 300 ? `${s.slice(0, 300)}…` : s);
      out.push({ field: labels[key], from: clip(a), to: clip(b) });
    }
  }
  return out;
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
