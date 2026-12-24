import { normalizeYearMonth } from "@/lib/utils";

/**
 * บิลมี 2 วันที่ที่ห้ามปนกัน:
 * - billingDate  = วันที่ออกบิลจริง ตามเวลาไทย (ฐานข้อมูล: invoices.created_at)
 * - billingMonth = รอบบิล เช่น "2026-12" (ฐานข้อมูล: invoices.billing_month)
 * บิลรอบ ธ.ค. ที่ออกวันที่ 2 ม.ค. ยังเป็นรอบ ธ.ค.
 */
type InvoiceDates = { billingMonth?: string; billingDate?: string };

/** วันที่ตามเวลาไทย (YYYY-MM-DD) — toISOString() เป็นเวลาสากล ก่อน 7 โมงเช้าจะได้วันของเมื่อวาน */
export function thaiDate(value: string | Date = new Date()): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
}

/** รอบบิล "YYYY-MM" (บิลที่ไม่ได้ระบุรอบ = เดือนที่ออกบิล) */
export function invoiceMonth(inv: InvoiceDates): string {
  return normalizeYearMonth(inv.billingMonth) || normalizeYearMonth(inv.billingDate);
}

/** ใช้เรียงบิลเก่า → ใหม่: รอบบิลก่อน แล้ววันที่ออก */
export function invoiceDateKey(inv: InvoiceDates): string {
  return `${invoiceMonth(inv)}|${inv.billingDate || ""}`;
}
