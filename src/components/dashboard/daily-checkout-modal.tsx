"use client";

import React, { useState, useEffect } from "react";
import { DailyBooking, Room } from "@/types/dormitory";
import {
  Receipt,
  DoorOpen,
  Calendar,
  User,
  Phone,
  CreditCard,
  Banknote,
  QrCode,
  ShieldAlert,
  CheckCircle2,
  X,
  Sparkles,
  ArrowRight,
  Zap,
  Droplets,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { DailyPayMethod, PayMethodPicker } from "@/components/dashboard/daily-checkin-modal";
import { dailyCheckoutAmounts } from "@/lib/daily-payments";
import { isMeterDecreased } from "@/lib/meter-check";
import { MeterDecreaseWarning } from "@/components/meter/meter-decrease-warning";
export { dailyCheckoutAmounts };

interface DailyCheckoutModalProps {
  isOpen: boolean;
  booking: DailyBooking | null;
  room?: Room;
  electricRate?: number;
  waterRate?: number;
  /** ซ่อนส่วนบันทึกเลขมิเตอร์ (สาขารายวันอย่างเดียว) */
  hideMeters?: boolean;
  onClose: () => void;
  onConfirmCheckout: (data: {
    booking: DailyBooking;
    extraCharges: number;
    extraNote: string;
    paymentMethod: DailyPayMethod;
    electricPrev?: number;
    electricCurr?: number;
    waterPrev?: number;
    waterCurr?: number;
    chargeUtilities?: boolean;
    electricCost?: number;
    waterCost?: number;
    elecUnits?: number;
    waterUnits?: number;
  }) => Promise<void>;
}

export function DailyCheckoutModal({
  isOpen,
  booking,
  room,
  electricRate = 8,
  waterRate = 18,
  hideMeters = false,
  onClose,
  onConfirmCheckout,
}: DailyCheckoutModalProps) {
  const [extraCharges, setExtraCharges] = useState<number>(0);
  const [extraNote, setExtraNote] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<DailyPayMethod>("cash");
  const [elecPrev, setElecPrev] = useState<number | "">(0);
  const [elecCurr, setElecCurr] = useState<number | "">(0);
  const [waterPrev, setWaterPrev] = useState<number | "">(0);
  const [waterCurr, setWaterCurr] = useState<number | "">(0);
  const chargeUtilities = false;
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (booking) {
      setExtraCharges(0);
      setExtraNote("");
      setPaymentMethod("cash");

      setIsSubmitting(false);

      const baseElec = room?.currentElectricMeter ?? booking.electricCheckIn ?? 0;
      const baseWater = room?.currentWaterMeter ?? booking.waterCheckIn ?? 0;
      setElecPrev(baseElec);
      setElecCurr(baseElec);
      setWaterPrev(baseWater);
      setWaterCurr(baseWater);
    }
  }, [booking, room]);

  if (!isOpen || !booking) return null;

  const amounts = dailyCheckoutAmounts(booking, Number(extraCharges) || 0);
  const totalRoomPrice = amounts.roomTotal;

  const elecPrevNum = elecPrev === "" ? 0 : Number(elecPrev);
  const elecCurrNum = elecCurr === "" ? elecPrevNum : Number(elecCurr);
  const elecUnitsUsed = Math.max(0, elecCurrNum - elecPrevNum);
  const elecCost = elecUnitsUsed * electricRate;

  const waterPrevNum = waterPrev === "" ? 0 : Number(waterPrev);
  const waterCurrNum = waterCurr === "" ? waterPrevNum : Number(waterCurr);
  const waterUnitsUsed = Math.max(0, waterCurrNum - waterPrevNum);
  const waterCost = waterUnitsUsed * waterRate;

  // ซ่อนช่องมิเตอร์ (สาขารายวันอย่างเดียว) = ไม่ได้กรอกเลข ไม่ต้องตรวจ
  const hasDecreasedMeter =
    !hideMeters && (isMeterDecreased(elecPrevNum, elecCurr) || isMeterDecreased(waterPrevNum, waterCurr));

  const totalUtilityCost = elecCost + waterCost;
  const grandTotal = amounts.collect + (chargeUtilities ? totalUtilityCost : 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || hasDecreasedMeter) return;
    setIsSubmitting(true);
    try {
      await onConfirmCheckout({
        booking,
        extraCharges: Number(extraCharges) || 0,
        extraNote,
        paymentMethod,
        electricPrev: elecPrevNum,
        electricCurr: elecCurrNum,
        waterPrev: waterPrevNum,
        waterCurr: waterCurrNum,
        chargeUtilities,
        electricCost: chargeUtilities ? elecCost : 0,
        waterCost: chargeUtilities ? waterCost : 0,
        elecUnits: elecUnitsUsed,
        waterUnits: waterUnitsUsed,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/15 backdrop-blur-md flex items-center justify-center border border-white/20">
              <Receipt className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight">
                เช็คเอาท์ & บันทึกรับเงินห้องพักรายวัน
              </h3>
              <p className="text-xs text-emerald-100 mt-0.5">
                ห้อง {booking.roomNumber} • ผู้เข้าพัก: {booking.guestName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4 text-xs">
          {/* 1. Guest & Booking Summary */}
          <div className="p-3.5 rounded-2xl bg-[var(--subtle)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-[var(--foreground)] flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                ห้อง {booking.roomNumber} (พัก {booking.nights || 1} คืน)
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold text-[11px] border border-blue-500/20">
                รายวัน
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-[var(--muted)]">
              <div className="flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-[var(--foreground)] font-medium truncate">{booking.guestName}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                <span>{booking.guestPhone || "-"}</span>
              </div>
              <div className="flex items-center gap-1.5 col-span-2">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  {booking.checkInDate} ถึง {booking.checkOutDate} ({formatCurrency(booking.dailyRate || 0)}/คืน)
                </span>
              </div>
            </div>
          </div>

          {/* 2. Breakdown of Charges */}
          <div className="space-y-3">
            <h4 className="font-bold text-xs text-[var(--foreground)] uppercase tracking-wider">
              รายการเรียกเก็บเงิน (จะลงในหน้าใบแจ้งหนี้อัตโนมัติ)
            </h4>

            {/* Base Room Charge */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--card)] border border-[var(--border)]">
              <div>
                <div className="font-semibold text-[var(--foreground)]">ค่าห้องพักรายวัน</div>
                <div className="text-[11px] text-[var(--muted)]">
                  {booking.nights || 1} คืน x {formatCurrency(booking.dailyRate || 0)}
                </div>
              </div>
              <div className="text-right">
                <div className="font-bold text-sm text-[var(--foreground)]">{formatCurrency(totalRoomPrice)}</div>
                {amounts.paidAtCheckIn ? (
                  <div className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">✓ ชำระครบแล้ว (จอง + เช็คอิน)</div>
                ) : amounts.feePaid > 0 ? (
                  <div className="text-[10px] text-emerald-600 dark:text-emerald-400">หักค่าจองแล้ว {formatCurrency(amounts.feePaid)} · เหลือ {formatCurrency(amounts.roomDue)}</div>
                ) : null}
              </div>
            </div>

            {/* Additional Services / Damages / Minibar */}
            <div className="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-[var(--foreground)]">
                  ค่าบริการเสริม / มินิบาร์ / ค่าปรับ (ถ้ามี)
                </label>
                <div className="flex items-center gap-1">
                  <span className="text-[var(--muted)]">฿</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={extraCharges === 0 ? "" : extraCharges}
                    onChange={(e) => setExtraCharges(Math.max(0, Number(e.target.value) || 0))}
                    placeholder="0"
                    className="w-24 px-2 py-1 rounded-lg bg-[var(--subtle)] border border-[var(--border)] text-right font-bold text-xs text-[var(--foreground)] focus:border-emerald-500"
                  />
                </div>
              </div>
              {extraCharges > 0 && (
                <input
                  type="text"
                  value={extraNote}
                  onChange={(e) => setExtraNote(e.target.value)}
                  placeholder="ระบุรายละเอียด เช่น ค่าน้ำดื่ม 2 ขวด, ผ้าเช็ดตัวเปื้อน"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--subtle)] border border-[var(--border)] text-[11px] text-[var(--foreground)] focus:border-emerald-500"
                />
              )}
            </div>

            {/* Meter Readings Tracking & Calculation Section */}
            {!hideMeters && (
            <div className="p-3.5 rounded-2xl bg-[var(--subtle)] border border-[var(--border)] space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                <div className="flex items-center gap-1.5 font-bold text-xs text-[var(--foreground)]">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  <span>บันทึกเลขมิเตอร์วันเช็คเอาท์</span>
                </div>
                <div className="flex items-center gap-2">

                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                    chargeUtilities
                      ? "text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/30"
                      : "text-slate-600 dark:text-slate-400 bg-slate-500/10 border-slate-500/20"
                  }`}>
                    {chargeUtilities ? `คำนวณเพิ่ม +฿${totalUtilityCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}` : "รวมในค่าห้องแล้ว (฿0.00)"}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {/* Electricity */}
                <div className="p-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                      <Zap className="w-3 h-3" /> มิเตอร์ไฟ
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <div>
                      <span className="text-[10px] text-[var(--muted)] block">มิเตอร์เดิม:</span>
                      <input
                        type="number"
                        value={elecPrev}
                        readOnly aria-label="Previous electricity meter"
                        className="w-full px-2 py-1 rounded-lg bg-[var(--subtle)] border border-[var(--border)] font-mono text-xs"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold text-[var(--foreground)] block">วันเช็คเอาท์:</span>
                      <input
                        type="number"
                        min={elecPrevNum}
                        value={elecCurr}
                        onChange={(e) => setElecCurr(e.target.value === "" ? "" : Number(e.target.value))}
                        placeholder="0"
                        className="w-full px-2 py-1 rounded-lg bg-[var(--subtle)] border border-amber-500/40 font-mono text-xs font-bold text-amber-600 dark:text-amber-400 focus:outline-amber-500"
                      />
                    </div>
                  </div>
                  <MeterDecreaseWarning prev={elecPrevNum} curr={elecCurr} />
                </div>

                {/* Water */}
                <div className="p-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                      <Droplets className="w-3 h-3" /> มิเตอร์น้ำ
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <div>
                      <span className="text-[10px] text-[var(--muted)] block">มิเตอร์เดิม:</span>
                      <input
                        type="number"
                        value={waterPrev}
                        readOnly aria-label="Previous water meter"
                        className="w-full px-2 py-1 rounded-lg bg-[var(--subtle)] border border-[var(--border)] font-mono text-xs"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold text-[var(--foreground)] block">วันเช็คเอาท์:</span>
                      <input
                        type="number"
                        min={waterPrevNum}
                        value={waterCurr}
                        onChange={(e) => setWaterCurr(e.target.value === "" ? "" : Number(e.target.value))}
                        placeholder="0"
                        className="w-full px-2 py-1 rounded-lg bg-[var(--subtle)] border border-blue-500/40 font-mono text-xs font-bold text-blue-600 dark:text-blue-400 focus:outline-blue-500"
                      />
                    </div>
                  </div>
                  <MeterDecreaseWarning prev={waterPrevNum} curr={waterCurr} />
                </div>
              </div>

              <p className="text-[10px] text-[var(--muted)] leading-tight">
                * รายวันไม่คิดค่าน้ำ–ไฟเพิ่มเติม เลขมิเตอร์วันเช็คเอาท์จะบันทึกไว้และอัปเดตในผังห้องพัก มิเตอร์เดิมแก้ไขไม่ได้
              </p>
            </div>
            )}

            {/* คืนมัดจำ (หักค่าบริการเสริม/ค่าเสียหายจากมัดจำก่อน) */}
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1 leading-snug space-y-0.5">
                <div className="flex justify-between text-[11px] text-amber-800/90 dark:text-amber-300/90">
                  <span>{amounts.paidAtCheckIn ? "มัดจำคีย์การ์ด/กุญแจ (เก็บตอนเช็คอิน)" : "เงินมัดจำ"}</span>
                  <span className="font-semibold">{formatCurrency(amounts.keyDeposit)}</span>
                </div>
                {amounts.covered > 0 && (
                  <div className="flex justify-between text-[11px] text-rose-600 dark:text-rose-400">
                    <span>หัก ค่าบริการเสริม/ค่าเสียหาย</span>
                    <span className="font-semibold">−{formatCurrency(amounts.covered)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1 border-t border-amber-500/25 font-bold text-amber-900 dark:text-amber-200">
                  <span>คืนมัดจำให้ลูกค้า</span>
                  <span>{formatCurrency(amounts.refund)}</span>
                </div>
                {amounts.paidAtCheckIn && (
                  <p className="text-[10px] text-amber-800/70 dark:text-amber-300/70">บันทึกเป็นรายจ่าย "คืนมัดจำ" ในบัญชีอัตโนมัติ</p>
                )}
              </div>
            </div>

            {/* Total Revenue Banner & Itemized Breakdown */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-transparent border border-emerald-500/30 space-y-2">
              <div className="flex justify-between items-center text-xs">
                <span className="text-[var(--muted)]">
                  {amounts.paidAtCheckIn ? "ค่าห้องพัก (จ่ายครบแล้ว)" : `ค่าห้องพักคงเหลือ (${booking.nights || 1} คืน)`}
                </span>
                <span className="font-semibold text-[var(--foreground)]">{formatCurrency(amounts.roomDue)}</span>
              </div>
              {chargeUtilities && elecUnitsUsed > 0 && (
                <div className="flex justify-between items-center text-xs text-amber-600 dark:text-amber-400">
                  <span>ค่าไฟฟ้า ({elecUnitsUsed} หน่วย x ฿{electricRate})</span>
                  <span className="font-semibold">+{formatCurrency(elecCost)}</span>
                </div>
              )}
              {chargeUtilities && waterUnitsUsed > 0 && (
                <div className="flex justify-between items-center text-xs text-blue-600 dark:text-blue-400">
                  <span>ค่าน้ำประปา ({waterUnitsUsed} หน่วย x ฿{waterRate})</span>
                  <span className="font-semibold">+{formatCurrency(waterCost)}</span>
                </div>
              )}
              {Number(extraCharges) > 0 && (
                <div className="flex justify-between items-center text-xs text-amber-600 dark:text-amber-400">
                  <span>ค่าบริการเสริม / ค่าปรับ</span>
                  <span className="font-semibold">+{formatCurrency(Number(extraCharges))}</span>
                </div>
              )}
              {amounts.covered > 0 && (
                <div className="flex justify-between items-center text-xs text-emerald-600 dark:text-emerald-400">
                  <span>หักจากมัดจำแล้ว</span>
                  <span className="font-semibold">−{formatCurrency(amounts.covered)}</span>
                </div>
              )}
              <div className="pt-2 border-t border-emerald-500/20 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    ยอดที่ต้องเก็บเพิ่มจากลูกค้า (บันทึกรายรับ)
                  </div>
                  <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                    {grandTotal > 0 ? 'ลงในหน้าใบแจ้งหนี้เป็นสถานะ "ชำระแล้ว" อัตโนมัติ' : "ไม่มียอดเก็บเพิ่ม"}
                  </div>
                </div>
                <div className="text-xl font-black text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(grandTotal)}
                </div>
              </div>
            </div>
          </div>

          {/* 3. Payment Method */}
          <div>
            <label className="block font-semibold mb-2 text-[var(--foreground)]">
              ช่องทางการรับเงิน <span className="text-rose-500">*</span>
            </label>
            <PayMethodPicker value={paymentMethod} onChange={setPaymentMethod} />
          </div>

          {/* Action Buttons */}
          <div className="pt-3 border-t border-[var(--border)] flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl bg-[var(--subtle)] hover:bg-black/5 dark:hover:bg-white/5 border border-[var(--border)] font-semibold text-[var(--foreground)] transition cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSubmitting || hasDecreasedMeter}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold transition cursor-pointer shadow-md shadow-emerald-500/20 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>กำลังบันทึก...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {hasDecreasedMeter ? "เลขมิเตอร์ต่ำกว่าเดิม แก้ก่อนยืนยัน" : "ยืนยันเช็คเอาท์"}
                    {!hasDecreasedMeter && grandTotal > 0 ? ` · เก็บ ${formatCurrency(grandTotal)}` : ""}
                    {!hasDecreasedMeter && amounts.refund > 0 ? ` · คืนมัดจำ ${formatCurrency(amounts.refund)}` : ""}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
