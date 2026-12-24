import type { ContractItem, Invoice, InvoiceItem } from "@/types/dormitory";
import { invoiceMonth } from "@/lib/invoice-dates";
import { normalizeYearMonth } from "@/lib/utils";

/**
 * กติกาค่าเช่าเดือนแรก (ผู้ใช้เลือก 2026-12-24): เดือนที่เริ่มสัญญาจ่ายล่วงหน้าแล้วในบิลแรกเข้า (INV-M-…)
 * → บิลรอบเดือนนั้นไม่เก็บค่าเช่า/ค่าบริการรายการเดียวกันซ้ำ · รอบถัดไปเก็บตามปกติ
 */
export type RecurringCharge = "rent" | "common" | "tv" | "fridge";

/** ชื่อรายการในบิลแรกเข้า (handleAddTenantComplete ใน page.tsx) */
const MOVE_IN_ITEM: Record<RecurringCharge, RegExp> = {
  rent: /^ค่าเช่าห้องพักล่วงหน้า/,
  common: /ส่วนกลาง.*เดือนแรก$/,
  tv: /^ค่าบริการเช่าทีวี/,
  fridge: /^ค่าบริการเช่าตู้เย็น/,
};

/** เดือนแรกที่บิลแรกเข้าครอบคลุม = เดือนเริ่มของสัญญาที่ใกล้วันออกบิลที่สุด (สัญญาที่ต่อ/แก้ทีหลังไม่เกี่ยว) */
function coveredMonth(moveInBill: Invoice, contracts: ContractItem[]): string {
  const billed = new Date(moveInBill.billingDate).getTime();
  const distance = (c: ContractItem) => Math.abs(new Date(c.startDate).getTime() - billed);
  const [nearest] = contracts
    .filter(
      (c) =>
        c.roomNumber === moveInBill.roomNumber &&
        c.tenantName.trim() === moveInBill.tenantName.trim() &&
        Number.isFinite(distance(c))
    )
    .sort((a, b) => distance(a) - distance(b));
  return normalizeYearMonth(nearest?.startDate) || invoiceMonth(moveInBill);
}

/** รายการที่ผู้เช่าห้องนี้จ่ายไปแล้วสำหรับรอบเดือน month */
export function prepaidCharges(
  month: string,
  room: { roomNumber: string; tenantName: string },
  invoices: Invoice[],
  contracts: ContractItem[]
): Set<RecurringCharge> {
  const prepaid = new Set<RecurringCharge>();
  for (const bill of invoices) {
    if (!bill.invoiceNumber.startsWith("INV-M-") || bill.status !== "paid") continue;
    if (bill.roomNumber !== room.roomNumber || bill.tenantName.trim() !== room.tenantName.trim()) continue;
    // ทำสัญญา ธ.ค. เริ่ม ม.ค. → รอบ ธ.ค. ยังไม่เริ่มสัญญา ก็ไม่เก็บเหมือนกัน
    const covered = coveredMonth(bill, contracts);
    if (month !== covered && !(month >= invoiceMonth(bill) && month < covered)) continue;
    for (const charge of Object.keys(MOVE_IN_ITEM) as RecurringCharge[]) {
      if ((bill.items || []).some((it) => it.amount > 0 && MOVE_IN_ITEM[charge].test(it.name))) prepaid.add(charge);
    }
  }
  return prepaid;
}

/** รายการในบิลรายเดือน — จ่ายแล้วตอนทำสัญญา = แสดงเป็น 0 บาท ให้ผู้เช่าเห็นว่าไม่ได้เก็บซ้ำ */
export function recurringItem(name: string, amount: number, alreadyPaid: boolean): InvoiceItem {
  return alreadyPaid ? { name: `${name} - จ่ายแล้วตอนทำสัญญา`, amount: 0 } : { name, amount };
}
