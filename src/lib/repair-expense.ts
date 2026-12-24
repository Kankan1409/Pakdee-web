import type { ExpenseItem, RepairItem } from "@/types/dormitory";

/**
 * ค่าซ่อม → รายจ่ายหมวด "ซ่อมบำรุง" อัตโนมัติเมื่อปิดงาน (ผู้ใช้ขอ 2026-12-24)
 * ผูกกันด้วยข้อความ "ใบแจ้งซ่อม F0001" หน้าสุดของหมายเหตุ (ตาราง expenses ไม่มีคอลัมน์อ้างอิงใบแจ้งซ่อม)
 */
const repairRef = (repairId: string) => `ใบแจ้งซ่อม ${repairId}`;

export function findRepairExpense(expenses: ExpenseItem[], repair: RepairItem): ExpenseItem | undefined {
  return expenses.find(
    (e) =>
      e.category === "repairs" &&
      (e.propertyId || "prop-1") === (repair.propertyId || "prop-1") &&
      (e.notes || "").split(" · ")[0] === repairRef(repair.id)
  );
}

export function repairExpenseOf(repair: RepairItem, date: string): Omit<ExpenseItem, "id"> {
  const technician = (repair.technicianName || "").trim();
  return {
    propertyId: repair.propertyId,
    category: "repairs",
    title: `ค่าซ่อมห้อง ${repair.roomNumber}: ${repair.title}`.slice(0, 255),
    amount: Number(repair.cost) || 0,
    date,
    paidTo: technician || "ช่างซ่อม",
    notes: technician ? `${repairRef(repair.id)} · ช่าง ${technician}` : repairRef(repair.id),
  };
}

/**
 * ต้องทำอะไรกับรายจ่ายหลังแก้ใบแจ้งซ่อม
 * - ปิดงาน / เพิ่งใส่ค่าซ่อมหลังปิดงาน → ลงรายจ่าย · แก้ยอด → แก้ตาม · เปิดงานใหม่หรือยอดเป็น 0 → ลบ
 * - ผู้ใช้ลบรายจ่ายนั้นเองในหน้าบัญชี → ไม่ลงซ้ำตอนแก้ใบงานเรื่องอื่น
 */
export function repairExpenseAction(
  before: RepairItem,
  after: RepairItem,
  existing: ExpenseItem | undefined
): "create" | "update" | "delete" | null {
  const cost = Number(after.cost) || 0;
  if (after.status !== "completed" || cost <= 0) return existing ? "delete" : null;
  if (existing) return existing.amount === cost ? null : "update";
  const justCompleted = before.status !== "completed";
  const costJustAdded = !(Number(before.cost) > 0);
  return justCompleted || costJustAdded ? "create" : null;
}
