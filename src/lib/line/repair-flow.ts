import sharp from "sharp";
import { slipDatabase } from "@/lib/payment-slips-server";
import { RepairItem } from "@/types/dormitory";

/**
 * แจ้งซ่อมผ่าน LINE แบบถามทีละขั้น
 *  1) ผู้เช่ากด/พิมพ์ "แจ้งซ่อม" → ถาม "อะไรเสีย" (step: describe)
 *  2) ตอบว่าอะไรเสีย → ถามอาการ/รายละเอียด (step: detail) — ผู้เช่าเล่าเอง หรือกด "ข้าม"
 *  3) ตอบอาการ → เปิดใบแจ้งซ่อม (อาการ = รายละเอียดสำหรับช่าง) แล้วขอรูป (step: photo)
 *  3) ส่งรูป (ได้หลายรูป) → แนบเข้าใบแจ้งซ่อม · กด "เสร็จ" → ส่งใบรับเรื่องแจ้งซ่อม
 * สถานะเก็บในหน่วยความจำเซิร์ฟเวอร์ 30 นาที
 */

export const REPAIR_SESSION_TTL_MS = 30 * 60 * 1000;
export const REPAIR_MAX_PHOTOS = 5;
export const REPAIR_DONE_WORDS = /^(เสร็จ|เสร็จแล้ว|ไม่มีรูป|ข้าม|จบ|ส่งแล้ว|ok|done)$/i;
export const REPAIR_SKIP_WORDS = /^(ข้าม|ไม่มี|-|skip)$/i;
export const REPAIR_CANCEL_WORDS = /^(ยกเลิก|ยกเลิกแจ้งซ่อม|cancel)$/i;

export interface RepairSession {
  /** describe = ถามอะไรเสีย · detail = ถามอาการ/รายละเอียด · photo = รอรูป */
  step: "describe" | "detail" | "photo";
  /** อะไรเสีย (หัวข้อใบแจ้งซ่อม) */
  title?: string;
  propId: string;
  roomNumber: string;
  tenantName: string;
  tenantPhone?: string;
  repairId?: string;
  /** อาการที่ผู้เช่าเล่า */
  symptoms?: string;
  /** ลิงก์รูปทั้งหมดของใบแจ้งซ่อมนี้ */
  photos?: string[];
  reportedAt?: string;
  /** รูปที่ส่งมาก่อนพิมพ์อาการ (ยังไม่มีใบแจ้งซ่อม) */
  pendingPhotos: string[];
  photoCount: number;
  at: number;
}

const store: Map<string, RepairSession> =
  (globalThis as any).__pakdeeRepairSessions || ((globalThis as any).__pakdeeRepairSessions = new Map());

export function getRepairSession(userId?: string): RepairSession | undefined {
  if (!userId) return undefined;
  const s = store.get(userId);
  if (!s) return undefined;
  if (Date.now() - s.at > REPAIR_SESSION_TTL_MS) {
    store.delete(userId);
    return undefined;
  }
  return s;
}

export function setRepairSession(userId: string, session: Omit<RepairSession, "at">): RepairSession {
  const s = { ...session, at: Date.now() };
  store.set(userId, s);
  return s;
}

export function clearRepairSession(userId?: string) {
  if (userId) store.delete(userId);
}

export function guessRepairCategory(detail: string): RepairItem["category"] {
  if (/แอร์|ความเย็น|น้ำหยด/i.test(detail)) return "air";
  if (/น้ำ|ท่อ|ก๊อก|ชักโครก|ส้วม|อ่าง|ฝักบัว/i.test(detail)) return "plumbing";
  if (/ไฟ|หลอด|ปลั๊ก|สวิตช์|เบรกเกอร์/i.test(detail)) return "electric";
  if (/เตียง|ตู้|โต๊ะ|เก้าอี้|ประตู|หน้าต่าง|ล็อก|กุญแจ|ผ้าม่าน/i.test(detail)) return "furniture";
  return "other";
}

/** ปุ่มตัวเลือกอาการที่พบบ่อย (ขั้นถามว่าอะไรเสีย) */
export function repairDescribeQuickReply() {
  const pick = (label: string, text = label) => ({ type: "action", action: { type: "message", label, text } });
  return {
    items: [
      pick("❄️ แอร์ไม่เย็น", "แอร์ไม่เย็น"),
      pick("🚰 น้ำรั่ว/ท่อตัน", "น้ำรั่ว / ท่อตัน"),
      pick("💡 ไฟดับ/หลอดขาด", "ไฟดับ / หลอดไฟขาด"),
      pick("🚪 ประตู/กุญแจ", "ประตู / กุญแจเสีย"),
      pick("📷 ส่งรูปก่อน", "ส่งรูปก่อน"),
      pick("✖️ ยกเลิก", "ยกเลิก"),
    ],
  };
}

/** ขั้นถามอาการ: ข้าม / ยกเลิก */
export function repairDetailQuickReply() {
  return {
    items: [
      { type: "action", action: { type: "message", label: "⏭️ ข้าม", text: "ข้าม" } },
      { type: "action", action: { type: "message", label: "✖️ ยกเลิก", text: "ยกเลิก" } },
    ],
  };
}

export function repairDetailPrompt(title: string, roomNumber: string): string {
  return `🔧 "${title}" (ห้อง ${roomNumber})\n\nช่วยเล่าอาการเพิ่มหน่อยครับ ช่างจะได้เตรียมของมาถูก เช่น\n• เสียตรงไหน (ห้องนอน / ห้องน้ำ / ระเบียง)\n• อาการเป็นยังไง (มีเสียงดัง น้ำหยด เปิดไม่ติด กลิ่นไหม้)\n• เป็นมาตั้งแต่เมื่อไหร่ · สะดวกให้ช่างเข้าช่วงไหน\n\nถ้าไม่มีอะไรเพิ่ม กด "ข้าม" ได้ครับ`;
}

/** ปุ่มถ่ายรูป / เลือกจากอัลบั้ม / เสร็จ (ขั้นขอรูป) */
export function repairPhotoQuickReply() {
  return {
    items: [
      { type: "action", action: { type: "camera", label: "📷 ถ่ายรูป" } },
      { type: "action", action: { type: "cameraRoll", label: "🖼️ เลือกจากอัลบั้ม" } },
      { type: "action", action: { type: "message", label: "✅ เสร็จ / ไม่มีรูป", text: "เสร็จ" } },
    ],
  };
}

/**
 * ย่อรูป (ด้านยาว ≤ 1280px, JPEG) แล้วเก็บใน Supabase Storage bucket "repair-photos"
 * (docs/supabase_repair_photos.sql) → คืนลิงก์รูป · ถ้ายังไม่มี bucket ใช้ data URL แทน
 */
export async function storeRepairPhoto(propId: string, repairId: string, image: Buffer): Promise<string> {
  const jpeg = await sharp(image)
    .rotate()
    .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 72 })
    .toBuffer();
  try {
    const db = slipDatabase();
    const path = `${propId}/${repairId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await db.storage.from("repair-photos").upload(path, jpeg, { contentType: "image/jpeg", upsert: false });
    if (!error) {
      const { data } = db.storage.from("repair-photos").getPublicUrl(path);
      if (data?.publicUrl) return data.publicUrl;
    } else {
      console.warn("[REPAIR-PHOTO] storage upload failed, using inline image:", error.message);
    }
  } catch (err: any) {
    console.warn("[REPAIR-PHOTO] storage unavailable, using inline image:", err?.message);
  }
  // สำรอง: เก็บเป็น data URL ขนาดเล็กลงอีก (ไม่ให้ตารางใหญ่เกิน)
  const small = await sharp(jpeg).resize({ width: 800, height: 800, fit: "inside" }).jpeg({ quality: 60 }).toBuffer();
  return `data:image/jpeg;base64,${small.toString("base64")}`;
}

/**
 * บันทึกใบแจ้งซ่อมจาก LINE ลงฐานข้อมูลโดยตรง (service role) — ไม่ผ่านหน่วยความจำ/ซิงก์ของเซิร์ฟเวอร์
 * (เดิมใบแจ้งซ่อมบางใบไม่ถึงฐานข้อมูล ทำให้กด "เสร็จ" แล้วเงียบ)
 */
export async function nextRepairId(): Promise<string> {
  const db = slipDatabase();
  const { data } = await db.from("repairs").select("id").like("id", "F%");
  let max = 0;
  for (const row of data || []) {
    const m = String(row.id).match(/^F(\d+)$/i);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `F${String(max + 1).padStart(4, "0")}`;
}

export function repairFromSession(s: RepairSession): RepairItem {
  const detail = `${s.title || ""} ${s.symptoms || ""}`;
  return {
    id: s.repairId || "",
    propertyId: s.propId,
    roomNumber: s.roomNumber,
    title: (s.title || "แจ้งซ่อม").slice(0, 200),
    description: `แจ้งผ่าน LINE OA โดย ${s.tenantName}`,
    category: guessRepairCategory(detail),
    priority: "normal",
    status: "pending",
    cost: 0,
    reportedAt: s.reportedAt || new Date().toISOString(),
    photos: s.photos || [],
    tenantName: s.tenantName,
    tenantPhone: s.tenantPhone,
    workNotes: s.symptoms,
  };
}

export async function saveRepairRow(r: RepairItem): Promise<void> {
  const db = slipDatabase();
  const base: Record<string, any> = {
    id: r.id,
    property_id: r.propertyId,
    room_number: r.roomNumber,
    tenant_name: r.tenantName || "",
    category: r.category,
    title: r.title,
    description: r.description,
    status: r.status,
    technician_name: "",
    cost: 0,
    reported_at: r.reportedAt,
    photos: r.photos || [],
  };
  const extra: Record<string, any> = {
    priority: r.priority,
    tenant_phone: r.tenantPhone || "",
    work_notes: r.workNotes || "",
  };
  let { error } = await db.from("repairs").upsert({ ...base, ...extra }, { onConflict: "id" });
  if (error && /column/i.test(error.message)) {
    // ยังไม่ได้รัน docs/supabase_repair_work_order.sql → บันทึกเฉพาะคอลัมน์หลัก
    ({ error } = await db.from("repairs").upsert(base, { onConflict: "id" }));
  }
  if (error) throw new Error(`บันทึกใบแจ้งซ่อมไม่สำเร็จ: ${error.message}`);
}
