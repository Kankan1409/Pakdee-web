/**
 * ผังห้องไม่ตรงกับสัญญา (2026-12-23)
 * ผังห้องรู้ว่าห้องไหนมีคนพักจาก rooms.current_tenant_id อย่างเดียว — ถ้าข้อมูลห้องถูกทับ
 * (เช่น บั๊กเพิ่มห้องเลขซ้ำเดิม / หลายเครื่องเขียนทับกัน) ห้องจะขึ้น "ว่าง" ทั้งที่ยังมีสัญญาใช้งานอยู่
 * → ทำสัญญา/ลงทะเบียนซ้ำห้องเดิมได้
 *
 * ยึด "สัญญาที่ใช้งานอยู่" (status = active) เป็นหลักฐานว่าห้องยังมีคนเช่า
 * (ผู้เช่าในทะเบียนอย่างเดียวไม่ใช้ เพราะข้อมูลเก่าบางรายไม่มีวันย้ายออก)
 */
import type { ContractItem, Room, Tenant } from "@/types/dormitory";

const normRoomNo = (v?: string) => {
  const c = String(v || "").trim();
  return /^\d+$/.test(c) ? String(Number(c)) : c.toLowerCase();
};

/** สัญญาที่ใช้งานอยู่ของห้องนี้ (สาขาเดียวกัน) */
export function activeContractForRoom(room: Pick<Room, "roomNumber" | "propertyId">, contracts: ContractItem[]) {
  const no = normRoomNo(room.roomNumber);
  return contracts.find(
    (c) =>
      c.status === "active" &&
      normRoomNo(c.roomNumber) === no &&
      (!room.propertyId || !c.propertyId || c.propertyId === room.propertyId)
  );
}

export interface OrphanedOccupant {
  room: Room;
  contract: ContractItem;
  /** ผู้เช่าในทะเบียนของสัญญานี้ (ไม่มี = ผูกกลับเองไม่ได้ ต้องให้เจ้าของตรวจ) */
  tenant?: Tenant;
}

/** ห้องที่ผังบอกว่าไม่มีผู้เช่า แต่ยังมีสัญญาใช้งานอยู่ */
export function orphanedOccupant(room: Room, tenants: Tenant[], contracts: ContractItem[]): OrphanedOccupant | null {
  if (room.currentTenant) return null;
  const contract = activeContractForRoom(room, contracts);
  if (!contract) return null;
  const tenant =
    (contract.tenantId ? tenants.find((t) => t.id === contract.tenantId) : undefined) ||
    tenants.find(
      (t) =>
        !t.moveOutDate &&
        normRoomNo(t.roomNumber) === normRoomNo(room.roomNumber) &&
        t.fullName?.trim() === contract.tenantName?.trim()
    );
  // ผู้เช่าคนนี้ย้ายออกแล้ว หรือไปอยู่ห้องอื่นแล้ว → ไม่ใช่กรณีผังเพี้ยน (ปล่อยให้เจ้าของตรวจสัญญาเอง)
  if (tenant && (tenant.moveOutDate || (tenant.roomNumber && normRoomNo(tenant.roomNumber) !== normRoomNo(room.roomNumber)))) {
    return { room, contract };
  }
  return { room, contract, tenant };
}
