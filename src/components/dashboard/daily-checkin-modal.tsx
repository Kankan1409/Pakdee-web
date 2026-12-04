"use client";

import React, { useEffect, useState } from "react";
import { DailyBooking } from "@/types/dormitory";
import { Banknote, CheckCircle2, KeyRound, QrCode, Landmark, X, LogIn } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { dailyRoomAmounts } from "@/lib/daily-payments";

export type DailyPayMethod = "promptpay" | "cash" | "transfer";

export { dailyRoomAmounts } from "@/lib/daily-payments";

export function PayMethodPicker({ value, onChange }: { value: DailyPayMethod; onChange: (m: DailyPayMethod) => void }) {
  const opts: { id: DailyPayMethod; label: string; Icon: typeof QrCode }[] = [
    { id: "promptpay", label: "พร้อมเพย์", Icon: QrCode },
    { id: "transfer", label: "โอนธนาคาร", Icon: Landmark },
    { id: "cash", label: "เงินสด", Icon: Banknote },
  ];
  return (
    <div className="grid grid-cols-3 gap-2">
      {opts.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          className={`flex items-center justify-center gap-1.5 p-2 rounded-xl border text-xs transition cursor-pointer ${
            value === id
              ? "bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-bold"
              : "bg-[var(--subtle)] border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)]"
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
          {label}
        </button>
      ))}
    </div>
  );
}

interface DailyCheckInModalProps {
  booking: DailyBooking | null;
  onClose: () => void;
  onConfirm: (data: { booking: DailyBooking; keyDeposit: number; paymentMethod: DailyPayMethod }) => Promise<void>;
}

/**
 * เช็คอินรายวัน = เก็บค่าห้องส่วนที่เหลือ (หักค่าจองที่จ่ายตอนจองแล้ว) + มัดจำคีย์การ์ด/กุญแจ
 * (ผู้ใช้ขอ 2026-12-04) → ใบเสร็จชำระแล้ว 1 ใบ · มัดจำคืนตอนเช็คเอาท์
 */
export function DailyCheckInModal({ booking, onClose, onConfirm }: DailyCheckInModalProps) {
  const [keyDeposit, setKeyDeposit] = useState<number | "">(0);
  const [method, setMethod] = useState<DailyPayMethod>("cash");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (booking) {
      setKeyDeposit(Number(booking.keyDeposit || 0));
      setMethod("cash");
      setBusy(false);
    }
  }, [booking]);

  if (!booking) return null;
  const { roomTotal, feePaid, roomRemaining } = dailyRoomAmounts(booking);
  const deposit = Number(keyDeposit) || 0;
  const total = roomRemaining + deposit;

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm({ booking, keyDeposit: deposit, paymentMethod: method });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-4 bg-gradient-to-r from-blue-600 to-indigo-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-white/15 flex items-center justify-center">
              <LogIn className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm">เช็คอิน & รับเงินห้องพักรายวัน</h3>
              <p className="text-[11px] text-blue-100">
                ห้อง {booking.roomNumber} • {booking.guestName} • {booking.nights || 1} คืน
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs overflow-y-auto">
          <div className="p-3.5 rounded-2xl bg-[var(--subtle)] border border-[var(--border)] space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[var(--muted)]">
                ค่าห้องรวม ({booking.nights || 1} คืน × {formatCurrency(booking.dailyRate || 0)})
              </span>
              <span className="font-semibold">{formatCurrency(roomTotal)}</span>
            </div>
            <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
              <span>หัก ค่าจองที่จ่ายแล้ว</span>
              <span className="font-semibold">−{formatCurrency(feePaid)}</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-[var(--border)]">
              <span className="font-bold">ค่าห้องคงเหลือ</span>
              <span className="font-bold">{formatCurrency(roomRemaining)}</span>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="checkin-key-deposit" className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" /> มัดจำคีย์การ์ด / กุญแจ
              </label>
              <div className="flex items-center gap-1">
                <span className="text-[var(--muted)]">฿</span>
                <input
                  id="checkin-key-deposit"
                  type="number"
                  min="0"
                  step="any"
                  value={keyDeposit}
                  onChange={(e) => setKeyDeposit(e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
                  className="w-24 px-2 py-1 rounded-lg bg-[var(--card)] border border-[var(--border)] text-right font-bold"
                />
              </div>
            </div>
            <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">คืนให้ลูกค้าตอนเช็คเอาท์ (หักค่าเสียหายได้)</p>
          </div>

          <div className="p-4 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-between">
            <div>
              <div className="font-bold text-blue-800 dark:text-blue-300">ยอดที่เก็บตอนเช็คอิน</div>
              <div className="text-[10px] text-blue-700/80 dark:text-blue-300/80">ค่าห้องคงเหลือ + มัดจำ · ออกใบเสร็จชำระแล้ว</div>
            </div>
            <div className="text-xl font-black text-blue-700 dark:text-blue-300">{formatCurrency(total)}</div>
          </div>

          <div>
            <div className="font-semibold mb-2">ช่องทางรับเงิน</div>
            <PayMethodPicker value={method} onChange={setMethod} />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[var(--border)] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold cursor-pointer"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            {busy ? "กำลังบันทึก..." : `ยืนยันรับเงิน & เช็คอิน (${formatCurrency(total)})`}
          </button>
        </div>
      </div>
    </div>
  );
}
