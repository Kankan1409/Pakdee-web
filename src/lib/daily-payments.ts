/**
 * เงินห้องพักรายวัน 3 ช่วง (ผู้ใช้ขอ 2026-12-04)
 * 1) จอง: ค่าจอง = ส่วนหนึ่งของค่าห้อง (ค่าห้อง 500 จอง 200) → ใบเสร็จค่าจอง (รายรับ)
 * 2) เช็คอิน: ค่าห้องที่เหลือ (300) + มัดจำคีย์การ์ด/กุญแจ → ใบเสร็จ (รายรับ)
 * 3) เช็คเอาท์: ค่าบริการเสริม/ค่าเสียหายหักจากมัดจำก่อน → คืนมัดจำส่วนที่เหลือ (รายจ่าย "คืนมัดจำ")
 *    เกินมัดจำ → เก็บเพิ่ม (รายรับ)
 * รวมทั้งหมด: รายรับ − รายจ่าย = ค่าห้อง + ค่าบริการเสริม (มัดจำหักล้างกันพอดี)
 */
import type { DailyBooking } from "@/types/dormitory";

type Amountable = Pick<DailyBooking, "totalRoomPrice" | "dailyRate" | "nights" | "bookingFee" | "bookingFeePaidAt">;

/** ค่าห้องรวม / ค่าจองที่จ่ายแล้ว / ค่าห้องคงเหลือ */
export function dailyRoomAmounts(booking: Amountable) {
  const roomTotal = Number(booking.totalRoomPrice || (booking.dailyRate || 0) * (booking.nights || 1) || 0);
  const feePaid = booking.bookingFeePaidAt ? Math.min(roomTotal, Number(booking.bookingFee || 0)) : 0;
  return { roomTotal, feePaid, roomRemaining: Math.max(0, roomTotal - feePaid) };
}

/**
 * ยอดเช็คเอาท์
 * - แบบใหม่ (checkInPaidAt): ค่าห้องจ่ายครบแล้ว · ค่าบริการเสริมหักจากมัดจำก่อน
 * - แบบเก่า (การจองก่อนมีขั้นตอนนี้): เก็บค่าห้องคงเหลือ + ค่าบริการเสริม · คืนมัดจำเต็ม (ไม่ได้นับมัดจำเป็นรายรับ → ไม่ลงรายจ่าย)
 */
export function dailyCheckoutAmounts(
  booking: Amountable & Pick<DailyBooking, "checkInPaidAt" | "keyDeposit" | "roomDeposit">,
  extraCharges: number
) {
  const extras = Math.max(0, Number(extraCharges) || 0);
  const { roomTotal, feePaid, roomRemaining } = dailyRoomAmounts(booking);
  const paidAtCheckIn = Boolean(booking.checkInPaidAt);
  if (paidAtCheckIn) {
    const keyDeposit = Number(booking.keyDeposit || 0);
    const covered = Math.min(extras, keyDeposit);
    return { paidAtCheckIn, roomTotal, feePaid, roomDue: 0, extras, keyDeposit, covered, refund: keyDeposit - covered, collect: extras - covered };
  }
  const legacyDeposit = Number(booking.keyDeposit || 0) + Number(booking.roomDeposit || 0);
  return {
    paidAtCheckIn,
    roomTotal,
    feePaid,
    roomDue: roomRemaining,
    extras,
    keyDeposit: legacyDeposit,
    covered: 0,
    refund: legacyDeposit,
    collect: roomRemaining + extras,
  };
}

/**
 * บิล/ใบเสร็จของห้องรายวัน: INV-D-… (แบบเก่า) · INV-DBK-… ค่าจอง · INV-DCI-… เช็คอิน · INV-DCO-… เช็คเอาท์
 * (หน้าบัญชีเดิมดูแค่ "INV-D-" → ค่าจองไปตกหมวด "ค่าบริการอื่น ๆ" — ผู้ใช้แจ้ง 2026-12-04)
 */
export function isDailyInvoice(inv: { invoiceNumber?: string; tenantName?: string }): boolean {
  return /^INV-D(BK|CI|CO)?-/.test(inv.invoiceNumber || "") || /\(รายวัน\)/.test(inv.tenantName || "");
}
