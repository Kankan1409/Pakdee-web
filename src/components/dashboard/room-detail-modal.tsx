"use client";

import React, { useState } from "react";
import { Room, Property, ContractItem, DailyBooking, Invoice, tenantTypeOf } from "@/types/dormitory";
import { formatCurrency } from "@/lib/utils";
import { initialProperty } from "@/lib/defaults";
import type { DocumentType } from "@/components/documents/document-viewer-modal";
import { globalPopup } from "@/lib/popup-context";
import { roomAllowsDaily, roomAllowsMonthly } from "@/lib/rental-mode";
import { userTenantNote } from "@/lib/tenant-notes";
import {
  X,
  User,
  UserPlus,
  Phone,
  CreditCard,
  Zap,
  Droplets,
  Calendar,
  FileText,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  FileSignature,
  Receipt,
  CheckCircle2,
  Car,
  Mail,
  MapPin,
  Clock,
  Printer,
  Globe,
  Tag,
  Trash2,
  DoorOpen,
} from "lucide-react";

interface RoomDetailModalProps {
  room: Room | null;
  onClose: () => void;
  onOpenInvoice: () => void;
  onOpenDocument?: (docType: DocumentType) => void;
  onOpenAddTenant?: (roomId: string) => void;
  onOpenDailyBooking?: (roomNumber: string, bookingType?: "daily" | "monthly") => void;
  onUpdateStatus: (roomId: string, newStatus: Room["status"]) => void;
  onDeleteRoom?: (roomId: string) => void;
  property?: Property;
  contracts?: ContractItem[];
  dailyBookings?: DailyBooking[];
  /** การจองล่วงหน้าของห้องนี้ (ยังไม่ถึงวันเช็คอิน) */
  upcomingBookings?: DailyBooking[];
  onCancelBooking?: (bookingId: string) => void;
  onDailyCheckIn?: (bookingId: string, roomNumber: string) => void;
  onDailyCheckOut?: (bookingId: string, roomNumber: string, keyDeposit: number) => void;
  onOpenCheckout?: (roomId: string) => void;
  /** เอกสารจริงของผู้เช่าล่าสุดของห้องนี้ (ผู้ใช้ขอ 2026-12-04 — เดิมเป็นข้อมูลตัวอย่าง) */
  tenantDocs?: { contract?: ContractItem; invoice?: Invoice; receipt?: Invoice };
  onViewContract?: (contract: ContractItem) => void;
  onViewInvoice?: (invoice: Invoice) => void;
  onViewReceipt?: (invoice: Invoice) => void;
  /** ประเภทการเช่าของสาขา → ซ่อนปุ่มของแบบที่ไม่ได้ใช้ */
  rentalMode?: "both" | "monthly" | "daily";
}

export function RoomDetailModal({
  room,
  onClose,
  onOpenInvoice,
  onOpenDocument,
  onOpenAddTenant,
  onOpenDailyBooking,
  onUpdateStatus,
  onDeleteRoom,
  property = initialProperty,
  contracts = [],
  dailyBookings = [],
  upcomingBookings = [],
  onCancelBooking,
  onDailyCheckIn,
  onDailyCheckOut,
  onOpenCheckout,
  tenantDocs,
  onViewContract,
  onViewInvoice,
  onViewReceipt,
  rentalMode,
}: RoomDetailModalProps) {
  // ห้องกำหนดรายเดือน/รายวันเองได้ (สาขาแบบ "รายเดือน + รายวัน" — 2026-12-23)
  const showMonthly = roomAllowsMonthly(room, rentalMode);
  const showDaily = roomAllowsDaily(room, rentalMode);
  if (!room) return null;

  const tenant = room.currentTenant;
  const activeContract = contracts?.find(
    (c) => c.roomNumber === room.roomNumber && c.status === "active"
  );
  const deposit =
    activeContract?.depositAmount ||
    (room as any).depositAmount ||
    room.currentTenant?.depositAmount ||
    room.monthlyRate * 2;

  // Priority rule: If room status is cleaning, it is strictly CLEANING (cannot be daily or booked)
  const isCleaning = room.status === "cleaning";
  const activeDailyBooking = isCleaning
    ? undefined
    : dailyBookings?.find(
        (b) =>
          b.roomNumber === room.roomNumber &&
          (b.status === "confirmed" || b.status === "checked_in")
      );

  // A room is strictly DAILY if status is 'daily', has active daily booking, or tenant is tagged as daily guest
  const isDaily = !isCleaning && (
    room.status === "daily" ||
    Boolean(activeDailyBooking) ||
    Boolean(tenantTypeOf(room.currentTenant) === "daily")
  );

  // A room is strictly MONTHLY if NOT daily, NOT cleaning, and is occupied/overdue or has long-term tenant
  const isOccupiedMonthly = !isCleaning && !isDaily && (
    room.status === "occupied" ||
    room.status === "overdue" ||
    Boolean(activeContract) ||
    (Boolean(tenant) && tenantTypeOf(tenant) !== "daily")
  );

  const isOccupiedDaily = isDaily;
  const isOccupied = isOccupiedMonthly || isOccupiedDaily;


  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
        <div className="bg-[var(--card)] border border-[var(--border)] rounded-3xl w-full max-w-xl shadow-2xl flex flex-col max-h-[calc(100dvh-2rem)] overflow-y-auto">
          {/* Header */}
          <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-2xl font-bold text-[var(--foreground)] tracking-tight">
                ห้อง {room.roomNumber}
              </span>
              <span className="text-xs bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold px-2.5 py-1 rounded-lg border border-emerald-500/30">
                {room.type} (ชั้น {room.floor})
              </span>
              <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold uppercase tracking-wider ${
                room.status === "occupied"
                  ? "bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30"
                  : isCleaning
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                  : isDaily
                  ? "bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30"
                  : room.status === "vacant"
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                  : "bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30"
              }`}>
                {room.status === "occupied"
                  ? "มีผู้เช่า (รายเดือน)"
                  : isCleaning
                  ? "รอทำความสะอาด (ยังไม่พร้อมให้จอง)"
                  : isDaily
                  ? activeDailyBooking?.status === "checked_in"
                    ? "เข้าพักรายวันแล้ว"
                    : "จองรายวัน (มัดจำแล้ว)"
                  : room.status === "vacant"
                  ? "ห้องว่าง (พร้อมจอง)"
                  : room.status}
              </span>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl hover:bg-[var(--subtle)] text-[var(--muted)] hover:text-[var(--foreground)] transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Content Body */}
          <div className="p-6 space-y-5 overflow-y-auto max-h-[78vh] text-xs">
            {/* Tenant 14-Field Full Information Card */}
            {tenant ? (
              <div className="bg-[var(--subtle)] border border-[var(--border)] rounded-2xl p-4.5 space-y-3.5">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
                  <span className="text-xs font-bold text-[var(--foreground)] flex items-center gap-1.5">
                    <User className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>ข้อมูลผู้เช่าครบวงจร (14 ฟิลด์มาตรฐาน)</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] bg-blue-500/15 text-blue-600 dark:text-blue-400 font-semibold px-2 py-0.5 rounded-md border border-blue-500/30">
                      {room.rentalType === "daily" ? "รายวัน" : "สัญญาเช่ารายเดือน"}
                    </span>
                    <span className="text-[10px] bg-purple-500/15 text-purple-600 dark:text-purple-400 font-semibold px-2 py-0.5 rounded-md border border-purple-500/30 flex items-center gap-1">
                      <Globe className="w-2.5 h-2.5" />
                      {tenant.invoiceLang === "EN" ? "English" : "ภาษาไทย"}
                    </span>
                  </div>
                </div>

                {/* Primary Contact & Identity */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[11px] text-[var(--muted)]">ชื่อ-นามสกุล ผู้เช่า</div>
                    <div className="text-sm font-bold text-[var(--foreground)] mt-0.5">
                      {tenant.fullName}
                      {tenant.age && <span className="text-xs font-normal text-[var(--muted)] ml-1.5">({tenant.age} ปี)</span>}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--muted)]">เลขประจำตัวประชาชน (13 หลัก)</div>
                    <div className="text-xs font-mono font-bold text-[var(--foreground)] mt-0.5">
                      {tenant.idCard || "-"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--muted)]">เบอร์โทรศัพท์ติดต่อ</div>
                    <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-0.5">
                      <Phone className="w-3 h-3" />
                      <span>{tenant.phone || "-"}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--muted)]">ชื่อ LINE</div>
                    <div
                      className="text-xs font-bold text-teal-600 dark:text-teal-400 mt-0.5"
                      title={tenant.lineId || undefined}
                    >
                      {tenant.Line_Acc || tenant.lineAcc || tenant.lineDisplayName ||
                        (tenant.lineId ? "ผูก LINE แล้ว (ยังไม่มีชื่อ)" : "-")}
                    </div>
                  </div>
                  {tenant.taxId && (
                    <div className="col-span-full">
                      <div className="text-[11px] text-[var(--muted)]">เลขประจำตัวผู้เสียภาษี (เบิกบริษัท/นิติบุคคล)</div>
                      <div className="text-xs font-mono text-[var(--foreground)] mt-0.5">
                        {tenant.taxId}
                      </div>
                    </div>
                  )}
                  {tenant.email && (
                    <div>
                      <div className="text-[11px] text-[var(--muted)]">อีเมล</div>
                      <div className="text-xs text-[var(--foreground)] flex items-center gap-1 mt-0.5">
                        <Mail className="w-3 h-3 text-[var(--muted)]" />
                        <span>{tenant.email}</span>
                      </div>
                    </div>
                  )}
                  {tenant.vehiclePlate && (
                    <div>
                      <div className="text-[11px] text-[var(--muted)]">ทะเบียนยานพาหนะ</div>
                      <div className="text-xs font-semibold text-[var(--foreground)] flex items-center gap-1 mt-0.5">
                        <Car className="w-3 h-3 text-blue-500" />
                        <span>{tenant.vehiclePlate}</span>
                      </div>
                    </div>
                  )}
                  {tenant.emergencyContact && (
                    <div className="col-span-full">
                      <div className="text-[11px] text-[var(--muted)]">ผู้ติดต่อฉุกเฉิน (ความสัมพันธ์ & เบอร์)</div>
                      <div className="text-xs text-rose-600 dark:text-rose-400 font-medium mt-0.5">
                        {tenant.emergencyContact}
                      </div>
                    </div>
                  )}
                  {tenant.address && (
                    <div className="col-span-full">
                      <div className="text-[11px] text-[var(--muted)]">ที่อยู่ตามทะเบียนบ้าน/เดิม</div>
                      <div className="text-xs text-[var(--foreground)] mt-0.5">
                        {tenant.address}
                      </div>
                    </div>
                  )}
                  {tenant.idCardImageUrl && (
                    <div className="col-span-full p-2.5 rounded-2xl bg-[var(--card)] border border-[var(--border)] flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={tenant.idCardImageUrl}
                          alt="บัตรประชาชน"
                          className="w-14 h-10 object-cover rounded-xl border border-[var(--border)] shadow-xs shrink-0"
                        />
                        <div className="truncate">
                          <div className="text-[11px] font-bold text-[var(--foreground)] flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                            <span>รูปถ่ายบัตรประชาชน (Smart OCR)</span>
                          </div>
                          <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            ✓ ผ่านการยืนยันตัวตนเรียบร้อย
                          </div>
                        </div>
                      </div>
                      <a
                        href={tenant.idCardImageUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1 text-[10px] rounded-lg bg-[var(--subtle)] hover:bg-black/5 dark:hover:bg-white/5 border border-[var(--border)] text-[var(--foreground)] font-semibold transition cursor-pointer shrink-0"
                      >
                        ดูรูปเต็ม
                      </a>
                    </div>
                  )}
                  {userTenantNote(tenant.notes) && (
                    <div className="col-span-full p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 text-[11px]">
                      <strong>หมายเหตุ:</strong> {userTenantNote(tenant.notes)}
                    </div>
                  )}
                </div>

                {/* Lease Details */}
                {(() => {
                  const hasValidDate = !!room.leaseEndDate && !isNaN(new Date(room.leaseEndDate).getTime());
                  const countdownDays = hasValidDate
                    ? Math.ceil((new Date(room.leaseEndDate!).getTime() - new Date().setHours(0, 0, 0, 0)) / (1000 * 60 * 60 * 24))
                    : null;
                  return (
                    <div className="pt-2.5 border-t border-[var(--border)] grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 text-[var(--muted)] flex-wrap">
                        <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span>สิ้นสุดสัญญา: <strong className="text-[var(--foreground)]">{room.leaseEndDate || "-"}</strong></span>
                        {countdownDays !== null && !isNaN(countdownDays) && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              countdownDays <= 0
                                ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                                : countdownDays <= 30
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            }`}
                          >
                            {countdownDays < 0
                              ? `หมดสัญญาแล้ว (${Math.abs(countdownDays)} วัน)`
                              : countdownDays === 0
                              ? "หมดสัญญาวันนี้"
                              : `เหลืออีก ${countdownDays} วัน`}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[var(--muted)]">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>เงินประกันมัดจำ: <strong className="text-[var(--foreground)]">{formatCurrency(deposit)}</strong> (ก้อนเดียว)</span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : isDaily ? (
              <div className="bg-blue-500/10 border border-blue-500/30 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-blue-500/20 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                      <Calendar className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-[var(--foreground)] flex items-center gap-1.5">
                        <span>ข้อมูลการจองรายวัน (Daily Booking)</span>
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">
                        {activeDailyBooking ? `รหัสการจอง: ${activeDailyBooking.id}` : "จองห้องพักประเภทรายวัน"}
                      </div>
                    </div>
                  </div>
                  <span className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                    activeDailyBooking?.status === "checked_in"
                      ? "bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30"
                      : "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30"
                  }`}>
                    {activeDailyBooking?.status === "checked_in" ? "✓ เช็คอินเข้าพักแล้ว" : "มัดจำแล้ว ✓"}
                  </span>
                </div>

                {activeDailyBooking ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="bg-[var(--card)] p-3 rounded-xl border border-[var(--border)]">
                        <div className="text-[11px] text-[var(--muted)]">ชื่อผู้เข้าพัก</div>
                        <div className="text-sm font-bold text-[var(--foreground)] mt-0.5">
                          {activeDailyBooking.guestName || "ผู้เข้าพักรายวัน"}
                        </div>
                        {activeDailyBooking.guestPhone && (
                          <div className="text-[11px] text-[var(--muted)] mt-1 flex items-center gap-1">
                            <Phone className="w-3 h-3 text-emerald-500" />
                            <span>{activeDailyBooking.guestPhone}</span>
                          </div>
                        )}
                      </div>

                      <div className="bg-[var(--card)] p-3 rounded-xl border border-[var(--border)]">
                        <div className="text-[11px] text-[var(--muted)]">ระยะเวลาเข้าพัก ({activeDailyBooking.nights} คืน)</div>
                        <div className="text-xs font-semibold text-[var(--foreground)] mt-0.5">
                          {activeDailyBooking.checkInDate} ถึง {activeDailyBooking.checkOutDate}
                        </div>
                        <div className="text-[10px] text-[var(--muted)] mt-1">
                          เช็คอิน 14:00 • เช็คเอาท์ 12:00
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="bg-emerald-500/10 border border-emerald-500/25 p-3 rounded-xl">
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">ค่าห้องพักรวม</div>
                        <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5">
                          {formatCurrency(activeDailyBooking.totalRoomPrice)}
                        </div>
                        <div className="text-[10px] text-[var(--muted)] mt-0.5">
                          {formatCurrency(activeDailyBooking.dailyRate)} / คืน
                        </div>
                      </div>

                      <div className="bg-amber-500/10 border border-amber-500/25 p-3 rounded-xl">
                        <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" />
                          <span>มัดจำกุญแจ/คีย์การ์ด (ชำระแล้ว ✓)</span>
                        </div>
                        <div className="text-base font-extrabold text-amber-700 dark:text-amber-300 mt-0.5">
                          {formatCurrency(activeDailyBooking.keyDeposit)}
                        </div>
                        <div className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5 font-medium">
                          คืนให้ลูกค้าเมื่อเช็คเอาท์
                        </div>
                      </div>
                    </div>

                    {/* Daily Action Buttons */}
                    <div className="pt-2 flex flex-col sm:flex-row items-center gap-2">
                      {activeDailyBooking.status === "confirmed" && onDailyCheckIn && (
                        <button
                          type="button"
                          onClick={() => {
                            onDailyCheckIn(activeDailyBooking.id, room.roomNumber);
                            onClose();
                          }}
                          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-500/20 transition cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>เช็คอินเข้าพัก (Check-in ผู้เข้าพัก)</span>
                        </button>
                      )}
                      {activeDailyBooking.status === "confirmed" && onCancelBooking && (
                        <button
                          type="button"
                          onClick={() => {
                            onCancelBooking(activeDailyBooking.id);
                            onClose();
                          }}
                          className="w-full py-2.5 rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 font-bold text-xs transition cursor-pointer"
                        >
                          ยกเลิกการจอง
                        </button>
                      )}
                      {activeDailyBooking.status === "checked_in" && onDailyCheckOut && (
                        <button
                          type="button"
                          onClick={() => {
                            onDailyCheckOut(activeDailyBooking.id, room.roomNumber, activeDailyBooking.keyDeposit);
                            onClose();
                          }}
                          className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-md shadow-rose-500/20 transition cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          <DoorOpen className="w-4 h-4" />
                          <span>เช็คเอาท์ & คืนเงินมัดจำ ({formatCurrency(activeDailyBooking.keyDeposit)})</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="text-xs text-[var(--muted)]">
                      ห้องนี้ตั้งสถานะเป็นรายวัน อัตราค่าห้อง {formatCurrency(room.dailyRate)}/คืน
                    </div>
                    {onOpenDailyBooking && showDaily && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenDailyBooking(room.roomNumber);
                          onClose();
                        }}
                        className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md transition cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <Calendar className="w-4 h-4" />
                        <span>เปิดใบจอง / บันทึกข้อมูลลูกค้า</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : isCleaning ? (
              <div className="bg-amber-500/10 border-2 border-amber-500/30 rounded-2xl p-5 space-y-4 text-center">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div>
                  <div className="text-amber-700 dark:text-amber-300 font-bold text-base flex items-center justify-center gap-1.5">
                    <span>🧹 ห้องอยู่ระหว่างรอทำความสะอาด (Cleaning in Progress)</span>
                  </div>
                  <div className="text-xs text-[var(--muted)] mt-1.5 max-w-md mx-auto leading-relaxed">
                    ห้องนี้ยังไม่พร้อมเปิดให้เช่าหรือจองห้องพัก กรุณาให้แม่บ้านทำความสะอาดและตรวจเช็คความเรียบร้อย จากนั้นกดปุ่ม <strong className="text-emerald-600 dark:text-emerald-400 font-bold">"ยืนยันห้องสะอาดแล้ว"</strong> ด้านล่างเพื่อปรับสถานะเป็น <strong className="text-emerald-600 dark:text-emerald-400 font-bold">"ห้องว่าง"</strong> จึงจะสามารถเปิดจองได้
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-5 space-y-3.5">
                <div className="text-center">
                  <div className="text-emerald-600 dark:text-emerald-400 font-bold text-base flex items-center justify-center gap-1.5">
                    <Sparkles className="w-4 h-4" />
                    <span>ห้องว่างพร้อมเข้าอยู่ (Vacant Room)</span>
                  </div>
                  <div className="text-xs text-[var(--muted)] mt-1">
                    {[
                      showMonthly ? `อัตราค่าเช่ารายเดือน ${formatCurrency(room.monthlyRate)}/เดือน` : "",
                      showDaily ? `รายวัน ${formatCurrency(room.dailyRate)}/คืน` : "",
                    ]
                      .filter(Boolean)
                      .join(" • ")}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                  {onOpenAddTenant && showMonthly && (
                    <button
                      type="button"
                      onClick={() => onOpenAddTenant(room.id)}
                      className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-500/20 transition cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>ทำสัญญาห้องพัก / ลงทะเบียนเข้าพัก</span>
                    </button>
                  )}
                  {onOpenDailyBooking && showDaily && (
                    <button
                      type="button"
                      onClick={() => onOpenDailyBooking(room.roomNumber, "daily")}
                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md shadow-blue-500/20 transition cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Calendar className="w-4 h-4" />
                      <span>จองห้องพักรายวัน</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {upcomingBookings.length > 0 && (
              <div className="border border-blue-500/30 bg-blue-500/10 rounded-2xl p-4 space-y-2">
                <div className="font-bold text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4" />
                  <span>จองล่วงหน้า ({upcomingBookings.length})</span>
                </div>
                {upcomingBookings.map((b) => (
                  <div key={b.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[var(--foreground)]">
                      <strong>{b.guestName}</strong> {b.checkInDate} ถึง {b.checkOutDate}
                    </span>
                    {onCancelBooking && (
                      <button
                        type="button"
                        onClick={() => {
                          onCancelBooking(b.id);
                          onClose();
                        }}
                        className="px-2.5 py-1 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 font-semibold transition cursor-pointer"
                      >
                        ยกเลิกการจอง
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Meter Readings Card — สาขารายวันอย่างเดียวไม่ใช้มิเตอร์ → ซ่อน (ผู้ใช้ขอ 2026-12-22) */}
            {showMonthly && (
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[var(--subtle)] border border-[var(--border)] rounded-2xl p-3.5">
                <div className="flex items-center justify-between text-xs text-amber-500 font-medium mb-1">
                  <span className="flex items-center gap-1">
                    <Zap className="w-3.5 h-3.5" /> ไฟฟ้า
                  </span>
                  <span className="text-[10px] text-[var(--muted)]">{property.electricRate} บ./หน่วย</span>
                </div>
                <div className="text-xl font-bold text-[var(--foreground)] font-mono">
                  {room.currentElectricMeter}
                </div>
                <div className="text-[10px] text-[var(--muted)] mt-0.5">
                  เลขมิเตอร์ล่าสุด
                </div>
              </div>

              <div className="bg-[var(--subtle)] border border-[var(--border)] rounded-2xl p-3.5">
                <div className="flex items-center justify-between text-xs text-cyan-500 font-medium mb-1">
                  <span className="flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5" /> น้ำประปา
                  </span>
                  <span className="text-[10px] text-[var(--muted)]">{property.waterRate} บ./หน่วย</span>
                </div>
                <div className="text-xl font-bold text-[var(--foreground)] font-mono">
                  {room.currentWaterMeter}
                </div>
                <div className="text-[10px] text-[var(--muted)] mt-0.5">
                  เลขมิเตอร์ล่าสุด
                </div>
              </div>
            </div>
            )}

            {/* เอกสารจริงของผู้เช่าล่าสุด · ไม่มีผู้เช่า = ไม่แสดง · ไม่มีเอกสาร = กดแล้วแจ้ง "ไม่มี…" (ผู้ใช้ขอ 2026-12-04) */}
            {tenant && (
              <div className="space-y-2 pt-1">
                <div className="text-xs font-bold text-[var(--foreground)] flex items-center justify-between">
                  <span>เอกสารของผู้เช่า ({tenant.fullName})</span>
                  <span className="text-[10px] text-[var(--muted)] font-normal">รองรับพิมพ์ A4 / PDF</span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    <button
                      type="button"
                      onClick={() => {
                        if (!tenantDocs?.contract) {
                          globalPopup.info("ไม่มีสัญญาเช่า", `ผู้เช่า ${tenant.fullName} ยังไม่มีสัญญาเช่าในระบบ`);
                          return;
                        }
                        onViewContract?.(tenantDocs.contract);
                      }}
                      className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl bg-purple-500/10 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/25 transition cursor-pointer text-center"
                    >
                      <FileSignature className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      <span className="font-bold text-[11px]">สัญญาเช่า</span>
                      <span className="text-[9px] text-[var(--muted)] font-mono">{tenantDocs?.contract?.startDate || "ไม่มี"}</span>
                    </button>
                  )}

                  {(
                    <button
                      type="button"
                      onClick={() => {
                        if (!tenantDocs?.invoice) {
                          globalPopup.info("ไม่มีบิลค้างชำระ", `ห้อง ${room.roomNumber} ไม่มีใบแจ้งหนี้ที่ยังไม่ได้ชำระ`);
                          return;
                        }
                        onViewInvoice?.(tenantDocs.invoice);
                      }}
                      className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 transition cursor-pointer text-center"
                    >
                      <Receipt className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="font-bold text-[11px]">ใบแจ้งหนี้</span>
                      <span className="text-[9px] text-[var(--muted)] font-mono">
                        {tenantDocs?.invoice ? `${tenantDocs.invoice.invoiceNumber} · ${formatCurrency(tenantDocs.invoice.totalAmount)}` : "ไม่มีบิลค้าง"}
                      </span>
                    </button>
                  )}

                  {(
                    <button
                      type="button"
                      onClick={() => {
                        if (!tenantDocs?.receipt) {
                          globalPopup.info("ไม่มีใบเสร็จ", `ผู้เช่า ${tenant.fullName} ยังไม่มีบิลที่ชำระแล้ว`);
                          return;
                        }
                        onViewReceipt?.(tenantDocs.receipt);
                      }}
                      className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl bg-teal-500/10 hover:bg-teal-500/20 text-teal-700 dark:text-teal-300 border border-teal-500/25 transition cursor-pointer text-center"
                    >
                      <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                      <span className="font-bold text-[11px]">ใบเสร็จล่าสุด</span>
                      <span className="text-[9px] text-[var(--muted)] font-mono">
                        {tenantDocs?.receipt ? `REC-${tenantDocs.receipt.invoiceNumber.replace("INV-", "")} · ${formatCurrency(tenantDocs.receipt.totalAmount)}` : "ไม่มี"}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Room Status Management */}
            <div className="space-y-2 pt-1 border-t border-[var(--border)]">
              <div className="text-xs font-semibold text-[var(--muted)]">
                การจัดการสถานะห้องพัก
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    onOpenInvoice();
                    onClose();
                  }}
                  className="flex items-center justify-center gap-2 p-2.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-xs font-semibold transition cursor-pointer hover:opacity-90"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>ดูใบแจ้งหนี้ / สลิป</span>
                </button>

                {room.status === "cleaning" ? (
                  <button
                    onClick={() => onUpdateStatus(room.id, "vacant")}
                    className="flex items-center justify-center gap-2 p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition cursor-pointer shadow-sm"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>ยืนยันห้องสะอาดแล้ว</span>
                  </button>
                ) : isDaily ? (
                  // สำหรับห้องพักรายวัน: ต้องเป็นปุ่ม Check-in ก่อน เมื่อเช็คอินแล้วจึงเป็น Check-out ไปตาม Step!
                  (() => {
                    const isCheckedIn =
                      activeDailyBooking?.status === "checked_in" ||
                      room.notes?.includes("เช็คอินแล้ว") ||
                      room.notes?.includes("เข้าพักแล้ว");

                    if (!isCheckedIn) {
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            const bookingId = activeDailyBooking?.id || `b-${room.roomNumber}-${Date.now()}`;
                            if (onDailyCheckIn) {
                              onDailyCheckIn(bookingId, room.roomNumber);
                            }
                            onClose();
                          }}
                          className="flex items-center justify-center gap-2 p-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition cursor-pointer shadow-sm shadow-blue-600/20"
                          title="เช็คอินเข้าพักห้องรายวัน"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>เช็คอินเข้าพัก (Check-in)</span>
                        </button>
                      );
                    }

                    return (
                      <button
                        type="button"
                        onClick={() => {
                          const bookingId = activeDailyBooking?.id || `b-${room.roomNumber}-${Date.now()}`;
                          const keyDep = activeDailyBooking?.keyDeposit ?? activeDailyBooking?.roomDeposit ?? 500;
                          if (onDailyCheckOut) {
                            onDailyCheckOut(bookingId, room.roomNumber, Number(keyDep));
                          }
                          onClose();
                        }}
                        className="flex items-center justify-center gap-2 p-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition cursor-pointer shadow-sm shadow-rose-600/20"
                        title="เช็คเอาท์ & คืนเงินมัดจำห้องพักรายวัน"
                      >
                        <DoorOpen className="w-3.5 h-3.5" />
                        <span>เช็คเอาท์ & คืนเงินมัดจำ</span>
                      </button>
                    );
                  })()
                ) : isOccupiedMonthly ? (
                  // สำหรับห้องพักรายเดือน: ไปหน้าระบบสรุปย้ายออก & คืนเงินประกัน
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenCheckout) {
                        onOpenCheckout(room.id);
                        onClose();
                      }
                    }}
                    className="flex items-center justify-center gap-2 p-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-xs font-semibold transition cursor-pointer"
                    title="ห้องนี้มีผู้เช่ารายเดือนอยู่ ดำเนินการย้ายออกและเคลียร์บิล"
                  >
                    <DoorOpen className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                    <span>แจ้งย้ายออก / คืนห้อง</span>
                  </button>
                ) : (
                  <button
                    onClick={() => onUpdateStatus(room.id, "cleaning")}
                    className="flex items-center justify-center gap-2 p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] hover:border-yellow-500 text-[var(--foreground)] text-xs font-medium transition cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-yellow-500" />
                    <span>แจ้งแม่บ้านทำความสะอาด</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-3.5 bg-[var(--subtle)] border-t border-[var(--border)] flex items-center justify-between">
            {onDeleteRoom ? (
              <button
                type="button"
                onClick={() => {
                  globalPopup.warning(
                    `ยืนยันการลบห้อง ${room.roomNumber}`,
                    `คุณต้องการลบห้อง ${room.roomNumber} ออกจากระบบใช่หรือไม่? ข้อมูลประวัติการใช้งานห้องนี้จะไม่สามารถกู้คืนได้`,
                    () => {
                      onDeleteRoom(room.id);
                      onClose();
                    },
                    "ยกเลิก"
                  );
                }}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 border border-rose-500/30 transition cursor-pointer flex items-center gap-1.5"
                title="ลบห้องนี้ออกจากระบบ"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>ลบห้องนี้</span>
              </button>
            ) : <div />}
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)] hover:bg-black/5 dark:hover:bg-white/5 transition cursor-pointer"
            >
              ปิดหน้าต่าง
            </button>
          </div>
        </div>
      </div>

      {/* Universal Document Viewer Modal (Printable A4) */}
    </>
  );
}
