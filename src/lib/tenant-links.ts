/**
 * ความสัมพันธ์ ผู้เช่า ↔ สัญญา ↔ การจองรายวัน ↔ ห้อง
 *
 * ผูกกันด้วยรหัส (contracts.tenant_id, daily_bookings.tenant_id, rooms.current_tenant_id)
 * ไม่ใช้เบอร์โทรเด็ดขาด (หลายคนใช้เบอร์เดียวกันได้)
 * ข้อมูลเก่าที่ยังไม่มี tenant_id เท่านั้นที่ใช้ "ชื่อตรงกัน + สาขาเดียวกัน (+ ห้องเดียวกัน)" แทน
 */
import { ContractItem, DailyBooking, Room, Tenant, tenantTypeOf } from "@/types/dormitory";

const norm = (v?: string) => (v || "").trim().toLowerCase();
const sameBranch = (a?: string, b?: string) => !a || !b || a === b;

/** ห้องที่ผู้เช่าอยู่ตอนนี้ (rooms.current_tenant_id) */
export function roomOfTenant(tenant: Tenant, rooms: Room[]): Room | undefined {
  return (
    rooms.find((r) => r.currentTenant?.id === tenant.id) ||
    // สำรองสำหรับข้อมูลเก่าที่ไม่มีรหัส — ข้ามแถวที่ย้ายออกแล้ว (คนชื่อเดิมย้ายห้อง: แถวห้องเก่าต้องไม่กลายเป็นห้องใหม่)
    rooms.find(
      (r) =>
        !tenant.moveOutDate &&
        tenant.roomId &&
        r.id === tenant.roomId &&
        r.currentTenant &&
        !r.currentTenant.id &&
        norm(r.currentTenant.fullName) === norm(tenant.fullName)
    )
  );
}

/**
 * สัญญาเก่าที่ไม่มี tenant_id → ยกให้ "ผู้เช่าคนเดียว" เท่านั้น (เดิมจับคู่ด้วยชื่อ ทำให้คนชื่อซ้ำ
 * เช่น "พี่บี" 3 แถว ได้สัญญา/ห้อง/วันที่/สถานะเดียวกันหมด — แถวประวัติเปลี่ยนตามกัน)
 * ลำดับ: คนที่อยู่ห้องนั้นตอนนี้ → คนที่บันทึกห้องนั้นไว้ตอนสร้าง (notes "ห้อง X") → คนแรกที่ชื่อตรง
 */
export function claimLegacyContracts(tenants: Tenant[], contracts: ContractItem[], rooms: Room[]): Map<string, string> {
  const claims = new Map<string, string>();
  for (const c of contracts) {
    if (c.tenantId) continue;
    const name = norm(c.tenantName);
    if (!name) continue;
    const same = tenants.filter(
      (t) => tenantTypeOf(t) !== "daily" && norm(t.fullName) === name && sameBranch(c.propertyId, t.propertyId)
    );
    if (same.length === 0) continue;
    const living = same.find((t) => roomOfTenant(t, rooms)?.roomNumber === c.roomNumber);
    const noted = same.find((t) => t.notes?.match(/ห้องs*([A-Za-z0-9_-]+)/)?.[1] === c.roomNumber);
    const owner = living || noted || (same.length === 1 ? same[0] : undefined);
    if (owner) claims.set(c.id, owner.id);
  }
  return claims;
}

/** สัญญาของผู้เช่ารายเดือน (ผู้เข้าพักรายวันไม่มีสัญญา) */
export function contractsOfTenant(
  tenant: Tenant | undefined,
  contracts: ContractItem[],
  roomNumber?: string,
  legacyClaims?: Map<string, string>
): ContractItem[] {
  if (!tenant || tenantTypeOf(tenant) === "daily") return [];
  const name = norm(tenant.fullName);
  return contracts.filter((c) =>
    c.tenantId
      ? c.tenantId === tenant.id
      : legacyClaims
        ? legacyClaims.get(c.id) === tenant.id
        : Boolean(name) &&
        norm(c.tenantName) === name &&
        sameBranch(c.propertyId, tenant.propertyId) &&
        (!roomNumber || c.roomNumber === roomNumber)
  );
}

/** การจองรายวันของผู้เข้าพัก (ใหม่สุดก่อน) */
export function bookingsOfTenant(tenant: Tenant | undefined, bookings: DailyBooking[], roomNumber?: string): DailyBooking[] {
  if (!tenant) return [];
  const isDaily = tenantTypeOf(tenant) === "daily";
  const name = norm(tenant.fullName);
  return bookings
    .filter((b) =>
      b.tenantId
        ? b.tenantId === tenant.id
        : isDaily &&
          Boolean(name) &&
          norm(b.guestName) === name &&
          sameBranch(b.propertyId, tenant.propertyId) &&
          (!roomNumber || b.roomNumber === roomNumber)
    )
    .sort((a, b) => (a.checkInDate < b.checkInDate ? 1 : -1));
}
