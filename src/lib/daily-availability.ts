/**
 * ห้องรายวัน: ว่างหรือไม่ว่างดูจาก "ช่วงวันที่จอง" ไม่ใช่แค่สถานะห้องตอนนี้ (2026-12-24)
 *
 * - จองล่วงหน้าไม่ล็อกห้อง ห้องยังว่างจนถึงวันเช็คอิน
 * - ช่วงวันนับ [เช็คอิน, เช็คเอาท์) → คนเก่าออก 12:00 คนใหม่เข้า 14:00 วันเดียวกันได้
 * - ถึงวันเช็คอินแล้ว = ห้องขึ้น "จองแล้ว" จนกว่าจะเช็คอินหรือยกเลิก (ลูกค้าไม่มาก็ไม่ปล่อยห้องเงียบ ๆ)
 */
import { DailyBooking, Room, tenantTypeOf } from "@/types/dormitory";

type Stay = Pick<DailyBooking, "id" | "roomNumber" | "status" | "checkInDate" | "checkOutDate">;

const day = (value?: string) => (value || "").slice(0, 10);

/** บวกวันจาก YYYY-MM-DD */
export function addDays(date: string, days: number): string {
  const d = new Date(`${day(date)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const isActive = (b: Stay) => b.status === "confirmed" || b.status === "checked_in";

const hasMonthlyTenant = (room: Room) =>
  room.status === "occupied" ||
  room.status === "overdue" ||
  Boolean(room.currentTenant?.fullName && tenantTypeOf(room.currentTenant) !== "daily");

/** การจองที่ชนกับช่วงวันที่ขอ — คนที่พักเกินกำหนดยังนับว่าใช้ห้องอยู่วันนี้ */
export function overlappingBooking<T extends Stay>(
  bookings: T[],
  roomNumber: string,
  checkIn: string,
  checkOut: string,
  today: string
): T | undefined {
  return bookings.find((b) => {
    if (b.roomNumber !== roomNumber || !isActive(b)) return false;
    const end = b.status === "checked_in" && day(b.checkOutDate) < today ? addDays(today, 1) : day(b.checkOutDate);
    return day(b.checkInDate) < checkOut && checkIn < end;
  });
}

/** เหตุผลที่จองห้องนี้ช่วงนี้ไม่ได้ · null = จองได้ */
export function roomBookingProblem(
  room: Room,
  bookings: Stay[],
  checkIn: string,
  checkOut: string,
  today: string
): string | null {
  if (hasMonthlyTenant(room)) return "มีผู้เช่ารายเดือนอยู่";
  if (room.status === "maintenance") return "ปิดซ่อมบำรุงอยู่";
  const clash = overlappingBooking(bookings, room.roomNumber, checkIn, checkOut, today);
  if (clash) {
    return clash.status === "checked_in"
      ? `มีผู้เข้าพักอยู่ (กำหนดออก ${day(clash.checkOutDate)})`
      : `มีคนจองแล้ว (${day(clash.checkInDate)} ถึง ${day(clash.checkOutDate)})`;
  }
  if (checkIn <= today) {
    if (room.status === "cleaning") return "รอทำความสะอาด";
    if (room.status === "daily" && !bookings.some((b) => b.roomNumber === room.roomNumber && isActive(b))) {
      return "มีผู้เข้าพักรายวันอยู่";
    }
  }
  return null;
}

/** เหตุผลที่ยังเช็คอินไม่ได้ · null = เช็คอินได้ */
export function checkInProblem(room: Room | undefined, booking: Stay, bookings: Stay[], today: string): string | null {
  if (!room) return `ไม่พบห้อง ${booking.roomNumber}`;
  if (booking.status !== "confirmed") return "การจองนี้เช็คอินหรือยกเลิกไปแล้ว";
  if (day(booking.checkInDate) > today) return `ยังไม่ถึงวันเช็คอิน (${day(booking.checkInDate)})`;
  if (hasMonthlyTenant(room)) return "ห้องนี้มีผู้เช่ารายเดือนอยู่";
  if (bookings.some((b) => b.id !== booking.id && b.roomNumber === booking.roomNumber && b.status === "checked_in")) {
    return "ผู้เข้าพักคนก่อนยังไม่เช็คเอาท์";
  }
  if (room.status === "cleaning") return 'ห้องยังรอทำความสะอาด กด "แจ้งเสร็จ" ก่อน';
  if (room.status === "maintenance") return "ห้องปิดซ่อมบำรุงอยู่";
  return null;
}

/** การจองที่ใช้ห้องอยู่ตอนนี้: คนที่เช็คอินแล้วก่อน → การจองที่ถึงวันเช็คอินแล้ว */
export function currentBooking<T extends Stay>(room: Room, bookings: T[], today: string): T | undefined {
  const own = bookings.filter((b) => b.roomNumber === room.roomNumber && isActive(b));
  const staying = own.find((b) => b.status === "checked_in");
  if (staying) return staying;
  if ((room.status !== "vacant" && room.status !== "daily") || hasMonthlyTenant(room)) return undefined;
  const due = own
    .filter((b) => day(b.checkInDate) <= today)
    .sort((a, b) => (day(a.checkInDate) < day(b.checkInDate) ? 1 : -1));
  return due.find((b) => day(b.checkOutDate) > today) || due[0];
}

/** การจองล่วงหน้าที่ยังไม่ถึงวันเช็คอิน ใกล้สุดก่อน */
export function upcomingBookings<T extends Stay>(bookings: T[], roomNumber: string, today: string): T[] {
  return bookings
    .filter((b) => b.roomNumber === roomNumber && b.status === "confirmed" && day(b.checkInDate) > today)
    .sort((a, b) => (day(a.checkInDate) < day(b.checkInDate) ? -1 : 1));
}

/**
 * สถานะห้องที่แสดง: คิดจากสถานะที่บันทึกไว้ + การจอง (ไม่เขียนกลับฐานข้อมูล)
 * - ว่าง + มีการจองที่ถึงวันแล้ว → รายวัน
 * - รายวัน แต่มีแค่การจองล่วงหน้า/ที่ยกเลิก (ข้อมูลเก่าที่ล็อกตั้งแต่วันจอง) → ว่าง
 */
export function roomsWithBookings(rooms: Room[], bookings: Stay[], today: string): Room[] {
  return rooms.map((room) => {
    if (room.status !== "vacant" && room.status !== "daily") return room;
    if (currentBooking(room, bookings, today)) {
      return room.status === "daily" ? room : { ...room, status: "daily" };
    }
    if (room.status === "daily" && bookings.some((b) => b.roomNumber === room.roomNumber)) {
      return { ...room, status: "vacant", currentTenant: undefined };
    }
    return room;
  });
}
