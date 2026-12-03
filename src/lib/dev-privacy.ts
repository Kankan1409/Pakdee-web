/**
 * dev เข้าบัญชีลูกค้าแทน (หน้าผู้ดูแลระบบ → "เข้าบัญชีนี้") ไม่เห็นข้อมูลการเงินของลูกค้า (ผู้ใช้เลือก 2026-12-03 แบบ ก)
 * ซ่อน: แดชบอร์ดภาพรวม (ยอดเงิน), ใบแจ้งหนี้ & บิล, ตรวจสลิป, ใบเสร็จ, บัญชีรายรับ-รายจ่าย,
 *       แท็บบัญชีธนาคาร & QR ในตั้งค่า, ยอดค้างชำระในผังห้อง
 * ที่เหลือ (ห้อง ผู้เช่า สัญญา แจ้งซ่อม มิเตอร์ ตั้งค่า LINE ฯลฯ) จัดการได้ปกติ
 */

export const FINANCE_TABS = ["dashboard", "invoices", "slips", "receipts", "reports", "billing"];

export function isFinanceHidden(user: { impersonatedBy?: string } | null | undefined): boolean {
  return Boolean(user?.impersonatedBy);
}
