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
