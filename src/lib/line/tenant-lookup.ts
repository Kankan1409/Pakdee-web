import { slipDatabase } from "@/lib/payment-slips-server";

/**
 * หาผู้เช่าที่ผูก LINE นี้ไว้ "จากฐานข้อมูลโดยตรง" (tenants.line_id + rooms.current_tenant_id)
 * ใช้แทน/สำรองข้อมูลในหน่วยความจำเซิร์ฟเวอร์ ซึ่งบางครั้งยังไม่อัปเดต/โหลดไม่ทัน
 * → บอทเคยตอบ "ยังไม่ได้ผูกห้อง" ทั้งที่ผูกแล้ว
 * คืนเฉพาะผู้เช่าที่ยังพักอยู่ (เป็นผู้เช่าปัจจุบันของห้อง)
 */
export interface LinkedTenant {
  id: string;
  fullName: string;
  phone?: string;
  roomNumber: string;
  roomId: string;
  propertyId: string;
}

export async function findLinkedTenantsByLineId(lineUserId?: string): Promise<LinkedTenant[]> {
  if (!lineUserId || !lineUserId.startsWith("U")) return [];
  try {
    const db = slipDatabase();
    const { data: tenants, error } = await db
      .from("tenants")
      .select("id, full_name, phone")
      .eq("line_id", lineUserId);
    if (error || !tenants?.length) return [];
    const ids = tenants.map((t: any) => String(t.id));
    const { data: rooms } = await db
      .from("rooms")
      .select("id, room_number, property_id, current_tenant_id")
      .in("current_tenant_id", ids);
    return (rooms || []).map((r: any) => {
      const t = tenants.find((x: any) => String(x.id) === String(r.current_tenant_id))!;
      return {
        id: String(t.id),
        fullName: t.full_name || "ผู้พักอาศัย",
        phone: t.phone && t.phone !== "-" ? t.phone : undefined,
        roomNumber: String(r.room_number),
        roomId: String(r.id),
        propertyId: String(r.property_id),
      };
    });
  } catch (err: any) {
    console.warn("[LINE] direct tenant lookup failed:", err?.message);
    return [];
  }
}

/**
 * LINE ของผู้เช่าห้องนี้ "จากฐานข้อมูลโดยตรง" — ใช้ตอนส่งบิล/สัญญาเข้า LINE
 * (เดิมหาจากข้อมูลในหน่วยความจำเซิร์ฟเวอร์ด้วยเลขห้องอย่างเดียว ซึ่งบางครั้งยังไม่อัปเดต
 *  → ขึ้น "ผู้เช่ายังไม่ได้ผูก LINE" ทั้งที่ผูกแล้ว — ผู้ใช้แจ้ง 2026-12-03)
 * ลำดับ: ผู้เช่าของบิล (tenantId) → ผู้เช่าปัจจุบันของห้อง (rooms.current_tenant_id)
 */
export async function findRoomTenantLineId(propertyId: string, roomNumber: string, tenantId?: string): Promise<string> {
  try {
    const db = slipDatabase();
    const ids: string[] = [];
    if (tenantId) ids.push(String(tenantId));
    const { data: rooms } = await db
      .from("rooms")
      .select("current_tenant_id, property_id, room_number")
      .eq("room_number", roomNumber)
      .eq("property_id", propertyId); // รหัสสาขาในฐาน = รหัสสั้น (P0001) อยู่แล้ว
    for (const r of rooms || []) if (r.current_tenant_id) ids.push(String(r.current_tenant_id));
    if (!ids.length) return "";
    const { data: tenants } = await db.from("tenants").select("id, line_id").in("id", Array.from(new Set(ids)));
    for (const id of ids) {
      const line = String((tenants || []).find((t: any) => String(t.id) === id)?.line_id || "");
      if (line.startsWith("U")) return line;
    }
    return "";
  } catch (err: any) {
    console.warn("[LINE] direct room tenant lookup failed:", err?.message);
    return "";
  }
}
