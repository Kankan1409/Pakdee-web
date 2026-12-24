"use client";

import React, { useState, useEffect } from "react";
import { Room, RoomStatus, RoomTypeConfig, defaultRoomTypes } from "@/types/dormitory";
import { Plus, Building, Layers, DollarSign, Zap, Droplets } from "lucide-react";
import { RentalMode, ROOM_RENTAL_OPTIONS, hasDaily, hasMonthly, normalizeRentalMode } from "@/lib/rental-mode";

interface AddRoomModalProps {
  isOpen: boolean;
  onClose: () => void;
  rentalMode?: "both" | "monthly" | "daily";
  onAddRoom: (roomData: {
    roomNumber: string;
    floor: number;
    type: string;
    monthlyRate: number;
    dailyRate?: number;
    rentalType?: RentalMode;
    status: RoomStatus;
  }) => Promise<void> | void;
  onAddBatchRooms?: (roomsList: {
    roomNumber: string;
    floor: number;
    type: string;
    monthlyRate: number;
    dailyRate?: number;
    rentalType?: RentalMode;
    status: RoomStatus;
  }[]) => Promise<void> | void;
  roomTypes?: RoomTypeConfig[];
  /** เลขห้องที่มีอยู่แล้วในสาขา — โหมดหลายห้องจะข้ามให้ (ไม่เขียนทับ) */
  existingRoomNumbers?: string[];
  /** ยังไม่มีประเภทห้อง → ปุ่มไปหน้าตั้งค่า */
  onGoToRoomTypes?: () => void;
}

/**
 * เลขห้องโหมดหลายชั้น = คำนำหน้าของชั้น + ลำดับห้อง (ผู้ใช้กำหนดเอง — ไม่มีตัวเลือกรูปแบบ)
 * - คำนำหน้าเป็นตัวอักษร: A + 1–10 → A1 … A10
 * - คำนำหน้าลงท้ายด้วยตัวเลข: ลำดับเติม 0 ให้ครบ 2 หลัก → 1 + 1–10 → 101 … 110 (ไม่งั้น 11 กับ 1+1 ซ้ำกัน)
 * - คำนำหน้าว่าง: ลำดับล้วน 1 … 10
 */
export function buildBatchRoomNumbers(opts: {
  /** คำนำหน้าเดียวทุกชั้น หรือแยกตามชั้น (เช่น ชั้น 1 = A, ชั้น 2 = B) */
  prefix: string | ((floor: number) => string);
  floorFrom: number;
  floorTo: number;
  roomFrom: number;
  roomTo: number;
  /** ช่วงลำดับห้องแยกตามชั้น (ชั้นละไม่เท่ากัน) — ไม่ส่ง = ใช้ roomFrom/roomTo ทุกชั้น */
  rangeOf?: (floor: number) => { from: number; to: number };
}): { floor: number; roomNumber: string }[] {
  const out: { floor: number; roomNumber: string }[] = [];
  const f1 = Math.min(opts.floorFrom, opts.floorTo);
  const f2 = Math.max(opts.floorFrom, opts.floorTo);
  for (let fl = f1; fl <= f2; fl++) {
    const range = opts.rangeOf ? opts.rangeOf(fl) : { from: opts.roomFrom, to: opts.roomTo };
    const r1 = Math.min(range.from, range.to);
    const r2 = Math.max(range.from, range.to);
    const prefix = typeof opts.prefix === "function" ? opts.prefix(fl) : opts.prefix;
    const pad = /\d$/.test(prefix) ? 2 : 0;
    for (let i = r1; i <= r2; i++) {
      out.push({ floor: fl, roomNumber: `${prefix}${String(i).padStart(pad, "0")}` });
    }
  }
  return out;
}

export function AddRoomModal({ isOpen, onClose, onAddRoom, onAddBatchRooms, roomTypes= defaultRoomTypes, existingRoomNumbers = [], rentalMode, onGoToRoomTypes }: AddRoomModalProps) {
  // ประเภทการเช่าของสาขา: ซ่อนช่องราคาของแบบที่ไม่ได้ใช้ (ผู้ใช้ขอ 2026-12-04)
  const branchMode = normalizeRentalMode(rentalMode);
  // สาขา "รายเดือน + รายวัน" → เลือกได้ว่าห้อง/ชั้นไหนเป็นรายเดือนหรือรายวัน (ผู้ใช้ขอ 2026-12-23)
  const canPickRoomRental = branchMode === "both";
  const [singleRental, setSingleRental] = useState<RentalMode>("both");
  const [floorRentals, setFloorRentals] = useState<Record<number, RentalMode>>({});
  const rentalOfFloor = (fl: number): RentalMode => (canPickRoomRental ? floorRentals[fl] ?? "both" : branchMode);
  const singleMode: RentalMode = canPickRoomRental ? singleRental : branchMode;
  const showMonthly = hasMonthly(singleMode);
  const showDaily = hasDaily(singleMode);
  const activeRoomTypes = roomTypes && roomTypes.length > 0 ? roomTypes : defaultRoomTypes;
  const defaultTypeObj = activeRoomTypes.find((r) => r.isDefault) || activeRoomTypes[0];
  const [mode, setMode] = useState<"single" | "batch">("single");
  const [roomNumber, setRoomNumber] = useState<string>("");
  const [floor, setFloor] = useState<number | "">(1);
  const [type, setType] = useState<string>("ห้องแอร์");
  const [monthlyRate, setMonthlyRate] = useState<number | "">(4000);
  const [dailyRate, setDailyRate] = useState<number | "">(650);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Sync with default type when modal opens or roomTypes changes
  useEffect(() => {
    if (isOpen) {
      const def = activeRoomTypes.find((r) => r.isDefault) || activeRoomTypes[0];
      if (!def) return;
      setType(def.name);
      setMonthlyRate(def.monthlyRate);
      setDailyRate(def.dailyRate);
      setBatchPrefix("");
      setRoomNumber("");
    }
  }, [isOpen, roomTypes]);

  const handleTypeChange = (newTypeName: string) => {
    setType(newTypeName);
    const matched = activeRoomTypes.find((r) => r.name === newTypeName);
    if (matched) {
      setMonthlyRate(matched.monthlyRate);
      setDailyRate(matched.dailyRate);
    }
  };

  // Batch Mode: หลายชั้น × หลายห้องในครั้งเดียว (ผู้ใช้ขอ 2026-12-04 — เดิมได้ทีละชั้น)
  const [batchPrefix, setBatchPrefix] = useState<string>("");
  const [floorFrom, setFloorFrom] = useState<number | "">(1);
  const [floorTo, setFloorTo] = useState<number | "">(1);
  const [batchStart, setBatchStart] = useState<number | "">(1);
  const [batchEnd, setBatchEnd] = useState<number | "">(10);
  // คำนำหน้าแยกชั้น (ผู้ใช้ขอ: ชั้น 2 เป็น B) — ไม่ได้แก้ = ใช้คำนำหน้าหลัก
  const [floorPrefixes, setFloorPrefixes] = useState<Record<number, string>>({});
  // ช่วงลำดับห้องแยกชั้น (ผู้ใช้ขอ: แต่ละชั้นจำนวนห้องไม่เท่ากัน) — ไม่ได้แก้ = ใช้ช่วงหลัก
  const [floorRanges, setFloorRanges] = useState<Record<number, { from?: number | ""; to?: number | "" }>>({});
  // ประเภทห้อง + ราคา แยกชั้น (ผู้ใช้ขอ: ชั้น 1 แอร์ราคาหนึ่ง ชั้น 2 แอร์อีกราคา ชั้น 3 พัดลม) — ไม่ได้แก้ = ใช้ค่าทุกชั้น
  const [floorRooms, setFloorRooms] = useState<Record<number, { type?: string; monthly?: number | ""; daily?: number | "" }>>({});
  // ปิดแล้วเปิดใหม่ = เริ่มฟอร์มใหม่ทั้งหมด (ผู้ใช้แจ้ง 2026-12-04 "ปิดแล้วเปิดใหม่ยังค้างอยู่")
  useEffect(() => {
    if (isOpen) {
      setMode("single");
      setFloor(1);
      setIsSubmitting(false);
      setFloorFrom(1);
      setFloorTo(1);
      setBatchStart(1);
      setBatchEnd(10);
      setFloorPrefixes({});
      setFloorRanges({});
      setFloorRooms({});
      setFloorRentals({});
      setSingleRental("both");
    }
  }, [isOpen]);

  if (!isOpen) return null;

  // ยังไม่มีประเภทห้อง (สาขาใหม่ไม่มีตัวอย่างให้แล้ว 2026-12-22) → ให้ไปเพิ่มที่ตั้งค่าก่อน
  if (activeRoomTypes.length === 0) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
        <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] w-full max-w-sm shadow-2xl p-6 text-center space-y-3 max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <div className="w-11 h-11 mx-auto rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
            <Building className="w-5 h-5" />
          </div>
          <h3 className="font-bold text-sm text-[var(--foreground)]">ยังไม่มีประเภทห้องพัก</h3>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            เพิ่มประเภทห้องและค่าเช่าก่อน ที่ <strong>ตั้งค่าหอพัก → ประเภทห้องพัก &amp; ราคา</strong> แล้วกด &quot;บันทึกการตั้งค่า&quot;
            จากนั้นกลับมาเพิ่มห้องได้เลย
          </p>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 rounded-xl bg-[var(--subtle)] text-[var(--muted)] text-xs font-semibold cursor-pointer"
            >
              ปิด
            </button>
            {onGoToRoomTypes && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onGoToRoomTypes();
                }}
                className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                ไปตั้งค่าประเภทห้อง
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const MAX_BATCH = 300;
  // คำนำหน้าของชั้น: แก้รายชั้น → คำนำหน้าทุกชั้น · ว่าง = ไม่มีคำนำหน้า (ผู้ใช้ขอ 2026-12-04)
  const defaultPrefixOf = (_fl: number) => batchPrefix.trim();
  const prefixOfFloor = (fl: number) => (floorPrefixes[fl] ?? defaultPrefixOf(fl)).trim();
  // ช่วงเริ่มต้นของแต่ละชั้น "ไล่ตามชั้น" (ผู้ใช้ขอ 2026-12-04): ชั้นแรก 101–110 → ชั้น 2 = 201–210, ชั้น 3 = 301–310
  // ใช้เมื่อเลขเริ่ม ≥ 100 (มีหลักชั้นอยู่ข้างหน้า) · เลขเล็กกว่า 100 (เช่น 1–10) = ทุกชั้นเหมือนกัน
  const floorStep = (() => {
    const s = Number(batchStart) || 0;
    return s >= 100 ? 10 ** (String(Math.floor(s)).length - 1) : 0;
  })();
  const defaultRangeOf = (fl: number) => {
    const shift = (fl - (Number(floorFrom) || 1)) * floorStep;
    const from = batchStart === "" ? "" : Number(batchStart) + shift;
    const to = batchEnd === "" ? "" : Number(batchEnd) + shift;
    return { from, to } as { from: number | ""; to: number | "" };
  };
  const rangeOfFloor = (fl: number) => {
    const o = floorRanges[fl] || {};
    const d = defaultRangeOf(fl);
    const from = Number(o.from !== undefined ? o.from : d.from) || 1;
    const to = Number(o.to !== undefined ? o.to : d.to) || from;
    return { from, to };
  };
  const typeOfFloor = (fl: number) => floorRooms[fl]?.type ?? type;
  const monthlyOfFloor = (fl: number) => (floorRooms[fl]?.monthly !== undefined ? floorRooms[fl]!.monthly! : monthlyRate);
  const dailyOfFloor = (fl: number) => (floorRooms[fl]?.daily !== undefined ? floorRooms[fl]!.daily! : dailyRate);
  const setFloorType = (fl: number, typeName: string) => {
    const matched = activeRoomTypes.find((r) => r.name === typeName);
    setFloorRooms((p) => ({
      ...p,
      [fl]: {
        ...(p[fl] || {}),
        type: typeName,
        ...(matched ? { monthly: matched.monthlyRate, daily: matched.dailyRate } : {}),
      },
    }));
  };
  const setFloorPrice = (fl: number, key: "monthly" | "daily", v: string) =>
    setFloorRooms((p) => ({ ...p, [fl]: { ...(p[fl] || {}), [key]: v === "" ? "" : Number(v) } }));
  const floorRoomEdited = (fl: number) =>
    typeOfFloor(fl) !== type || Number(monthlyOfFloor(fl)) !== Number(monthlyRate) || Number(dailyOfFloor(fl)) !== Number(dailyRate);
  // พิมพ์เลขเริ่ม → เลขสุดท้ายขยับตามโดยจำนวนห้องเท่าเดิม (ผู้ใช้ขอ 2026-12-04: พิมพ์ 101 → ได้ 110)
  const countOf = (from: number | "", to: number | "") => {
    const n = Number(to) - Number(from) + 1;
    return from !== "" && to !== "" && n >= 1 ? n : 10;
  };
  const setFloorRange = (fl: number, key: "from" | "to", v: string) =>
    setFloorRanges((p) => {
      const val = v === "" ? "" : Number(v);
      if (key === "from" && val !== "") {
        const cur = rangeOfFloor(fl);
        const n = countOf(cur.from, cur.to);
        return { ...p, [fl]: { ...(p[fl] || {}), from: val, to: val + n - 1 } };
      }
      return { ...p, [fl]: { ...(p[fl] || {}), [key]: val } };
    });
  const changeBatchStart = (v: string) => {
    if (v === "") {
      setBatchStart("");
      return;
    }
    const n = countOf(batchStart, batchEnd);
    setBatchStart(Number(v));
    setBatchEnd(Number(v) + n - 1);
  };
  const batchPlan = buildBatchRoomNumbers({
    prefix: prefixOfFloor,
    rangeOf: rangeOfFloor,
    floorFrom: Number(floorFrom) || 1,
    floorTo: Number(floorTo) || Number(floorFrom) || 1,
    roomFrom: Number(batchStart) || 1,
    roomTo: Number(batchEnd) || Number(batchStart) || 1,
  });
  // เลขซ้ำกันเองในชุดนี้ (เช่น แบบไม่มีเลขชั้น + ทุกชั้นคำนำหน้าเดียวกัน → A1 ซ้ำทุกชั้น)
  const dupNumbers = Array.from(
    batchPlan.reduce((m, r) => m.set(r.roomNumber, (m.get(r.roomNumber) || 0) + 1), new Map<string, number>())
  ).filter(([, n]) => n > 1).map(([no]) => no);
  const existingSet = new Set(existingRoomNumbers);
  // เพิ่มห้องเดี่ยว: เลขซ้ำห้องที่มีอยู่ → ห้ามบันทึก (เดิมเขียนทับห้องเดิม ผู้เช่าหายจากผัง — 2026-12-23)
  const normRoomNo = (v: string) => { const c = v.trim(); return /^\d+$/.test(c) ? String(Number(c)) : c.toLowerCase(); };
  const singleDup = roomNumber.trim() ? existingRoomNumbers.find((no) => normRoomNo(no) === normRoomNo(roomNumber)) : undefined;
  const batchNew = batchPlan.filter((r) => !existingSet.has(r.roomNumber));
  const batchSkipped = batchPlan.length - batchNew.length;
  const batchByFloor = Array.from(new Set(batchPlan.map((r) => r.floor))).map((fl) => {
    const list = batchPlan.filter((r) => r.floor === fl);
    return { floor: fl, first: list[0]?.roomNumber, last: list[list.length - 1]?.roomNumber, count: list.length };
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (mode === "single") {
      if (!roomNumber.trim() || singleDup) return;
      setIsSubmitting(true);
      try {
        await onAddRoom({
          roomNumber: roomNumber.trim(),
          floor: Number(floor) || 1,
          type,
          monthlyRate: Number(monthlyRate) || 0,
          dailyRate: Number(dailyRate) || 0,
          rentalType: singleMode,
          status: "vacant",
        });
        onClose();
      } finally {
        setIsSubmitting(false);
      }
    } else {
      const batchList: {
        roomNumber: string;
        floor: number;
        type: string;
        monthlyRate: number;
        dailyRate?: number;
        rentalType?: RentalMode;
        status: RoomStatus;
      }[] = [];

      if (batchPlan.length > MAX_BATCH || dupNumbers.length > 0) return;
      for (const item of batchNew) {
        batchList.push({
          roomNumber: item.roomNumber,
          floor: item.floor,
          type: typeOfFloor(item.floor),
          monthlyRate: Number(monthlyOfFloor(item.floor)) || 0,
          dailyRate: Number(dailyOfFloor(item.floor)) || 0,
          rentalType: rentalOfFloor(item.floor),
          status: "vacant" as RoomStatus,
        });
      }

      if (batchList.length === 0) return;

      setIsSubmitting(true);
      try {
        if (onAddBatchRooms) {
          await onAddBatchRooms(batchList);
        } else {
          for (const item of batchList) {
            await onAddRoom(item);
          }
        }
        onClose();
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className={`bg-[var(--card)] rounded-2xl border border-[var(--border)] w-full ${mode === "batch" ? "max-w-2xl" : "max-w-md"} shadow-2xl max-h-[92vh] overflow-y-auto`}>
        <div className="flex items-center justify-between p-4 border-b border-[var(--border)] bg-[var(--subtle)]">
          <div className="flex items-center gap-2">
            <Building className="w-4 h-4 text-emerald-600" />
            <h3 className="font-bold text-sm text-[var(--foreground)]">เพิ่มห้องพักใหม่</h3>
          </div>
          <button
            onClick={onClose}
            className="text-[var(--muted)] hover:text-[var(--foreground)] text-xs p-1"
          >
            ✕ ปิด
          </button>
        </div>

        {/* Mode Toggle */}
        <div className="p-4 border-b border-[var(--border)] flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode("single")}
            className={`flex-1 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              mode === "single"
                ? "bg-emerald-600 text-white shadow-sm"
                : "bg-[var(--subtle)] text-[var(--muted)]"
            }`}
          >
            เพิ่มทีละห้อง
          </button>
          <button
            type="button"
            onClick={() => setMode("batch")}
            className={`flex-1 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              mode === "batch"
                ? "bg-emerald-600 text-white shadow-sm"
                : "bg-[var(--subtle)] text-[var(--muted)]"
            }`}
          >
            เพิ่มหลายห้องพร้อมกัน (Batch)
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {mode === "single" ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">หมายเลขห้อง *</label>
                <input
                  type="text"
                  required
                  maxLength={10}
                  placeholder="เช่น 101, 201"
                  value={roomNumber}
                  onChange={(e) => setRoomNumber(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border text-xs font-bold text-[var(--foreground)] ${singleDup ? "border-rose-500" : "border-[var(--border)]"}`}
                />
                {singleDup && (
                  <p className="mt-1 text-[11px] font-semibold text-rose-600">มีห้อง {singleDup} อยู่แล้วในสาขานี้ — ใช้เลขอื่น หรือแก้ไขห้องเดิมจากผังห้อง</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">ชั้นที่ตั้ง *</label>
                <input
                  type="number"
                  required
                  value={floor}
                  placeholder="เช่น 1"
                  onChange={(e) => setFloor(e.target.value === "" ? "" : Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">จากชั้น *</label>
                  <input
                    type="number"
                    value={floorFrom}
                    placeholder="เช่น 1"
                    onChange={(e) => setFloorFrom(e.target.value === "" ? "" : Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">ถึงชั้น *</label>
                  <input
                    type="number"
                    value={floorTo}
                    placeholder="เช่น 3"
                    onChange={(e) => setFloorTo(e.target.value === "" ? "" : Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">คำนำหน้า (ทุกชั้น)</label>
                  <input
                    type="text"
                    maxLength={5}
                    placeholder="เว้นว่างได้"
                    value={batchPrefix}
                    onChange={(e) => setBatchPrefix(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">เริ่มลำดับ (ทุกชั้น) *</label>
                  <input
                    type="number"
                    value={batchStart}
                    placeholder="เช่น 1"
                    onChange={(e) => changeBatchStart(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">ถึงลำดับ (ทุกชั้น) *</label>
                  <input
                    type="number"
                    value={batchEnd}
                    placeholder="เช่น 10"
                    onChange={(e) => setBatchEnd(e.target.value === "" ? "" : Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                  />
                </div>
              </div>

              {/* ตัวอย่างเลขห้องที่จะสร้าง */}
              <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-1">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                  ตัวอย่างเลขห้อง · {batchByFloor.length} ชั้น · รวม {batchPlan.length} ห้อง
                </div>
                <div className="text-[10px] text-[var(--muted)]">เลขห้อง = คำนำหน้า + ลำดับ · แก้คำนำหน้า ช่วงห้อง ประเภทห้อง และราคา แยกแต่ละชั้นได้{canPickRoomRental ? " · เลือกได้ว่าชั้นไหนเป็นรายเดือน / รายวัน" : ""}</div>
                <div className="max-h-80 overflow-y-auto space-y-1.5 pt-1">
                  {batchByFloor.map((fl) => (
                    <div key={fl.floor} className="p-2 rounded-lg bg-[var(--card)]/60 border border-[var(--border)] space-y-1.5">
                    <div className="flex items-center gap-2 text-[11px] text-[var(--foreground)]">
                      <span className="w-10 shrink-0">ชั้น {fl.floor}</span>
                      <input
                        type="text"
                        maxLength={5}
                        aria-label={`คำนำหน้าชั้น ${fl.floor}`}
                        value={floorPrefixes[fl.floor] ?? defaultPrefixOf(fl.floor)}
                        placeholder="ไม่มี"
                        onChange={(e) => {
                          const v = e.target.value;
                          setFloorPrefixes((p) => ({ ...p, [fl.floor]: v }));
                        }}
                        className={`w-14 px-2 py-1 rounded-lg border text-[11px] font-mono text-center bg-[var(--card)] ${
                          floorPrefixes[fl.floor] !== undefined && floorPrefixes[fl.floor] !== defaultPrefixOf(fl.floor)
                            ? "border-emerald-500"
                            : "border-[var(--border)]"
                        }`}
                      />
                      <input
                        type="number"
                        aria-label={`เริ่มลำดับ ชั้น ${fl.floor}`}
                        value={floorRanges[fl.floor]?.from !== undefined ? floorRanges[fl.floor]!.from : defaultRangeOf(fl.floor).from}
                        onChange={(e) => setFloorRange(fl.floor, "from", e.target.value)}
                        className={`w-12 px-1 py-1 rounded-lg border text-[11px] font-mono text-center bg-[var(--card)] ${
                          floorRanges[fl.floor]?.from !== undefined && floorRanges[fl.floor]!.from !== defaultRangeOf(fl.floor).from
                            ? "border-emerald-500"
                            : "border-[var(--border)]"
                        }`}
                      />
                      <span className="text-[var(--muted)]">–</span>
                      <input
                        type="number"
                        aria-label={`ถึงลำดับ ชั้น ${fl.floor}`}
                        value={floorRanges[fl.floor]?.to !== undefined ? floorRanges[fl.floor]!.to : defaultRangeOf(fl.floor).to}
                        onChange={(e) => setFloorRange(fl.floor, "to", e.target.value)}
                        className={`w-12 px-1 py-1 rounded-lg border text-[11px] font-mono text-center bg-[var(--card)] ${
                          floorRanges[fl.floor]?.to !== undefined && floorRanges[fl.floor]!.to !== defaultRangeOf(fl.floor).to
                            ? "border-emerald-500"
                            : "border-[var(--border)]"
                        }`}
                      />
                      <span className="font-mono">
                        {fl.first}
                        {fl.count > 1 ? ` – ${fl.last}` : ""}
                      </span>
                      <span className="text-[10px] text-[var(--muted)]">({fl.count})</span>
                    </div>
                    {canPickRoomRental && (
                      <div className="flex items-center gap-2 text-[11px] pl-12">
                        <span className="text-[var(--muted)] shrink-0 font-medium">ปล่อยเช่า</span>
                        <RentalSegment value={rentalOfFloor(fl.floor)} onChange={(v) => setFloorRentals((p) => ({ ...p, [fl.floor]: v }))} />
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--foreground)] pl-12">
                      <select
                        aria-label={`ประเภทห้อง ชั้น ${fl.floor}`}
                        value={typeOfFloor(fl.floor)}
                        onChange={(e) => setFloorType(fl.floor, e.target.value)}
                        className={`flex-1 min-w-0 px-2 py-1 rounded-lg border text-[11px] bg-[var(--card)] cursor-pointer ${
                          typeOfFloor(fl.floor) !== type ? "border-emerald-500" : "border-[var(--border)]"
                        }`}
                      >
                        {activeRoomTypes.map((rt) => (
                          <option key={rt.id} value={rt.name}>
                            {rt.name}
                          </option>
                        ))}
                      </select>
                      {hasMonthly(rentalOfFloor(fl.floor)) && (<>
                      <span className="text-[var(--muted)] shrink-0 font-medium">ค่าเช่ารายเดือน ฿</span>
                      <input
                        type="number"
                        min="0"
                        aria-label={`ค่าเช่ารายเดือน ชั้น ${fl.floor}`}
                        value={monthlyOfFloor(fl.floor)}
                        onChange={(e) => setFloorPrice(fl.floor, "monthly", e.target.value)}
                        className={`w-20 px-2 py-1 rounded-lg border text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-[var(--card)] ${
                          Number(monthlyOfFloor(fl.floor)) !== Number(monthlyRate) ? "border-emerald-500" : "border-[var(--border)]"
                        }`}
                      />
                      </>)}
                      {hasDaily(rentalOfFloor(fl.floor)) && (<>
                      <span className="text-[var(--muted)] shrink-0 font-medium">ค่าห้องรายวัน ฿</span>
                      <input
                        type="number"
                        min="0"
                        aria-label={`ค่าเช่ารายวัน ชั้น ${fl.floor}`}
                        value={dailyOfFloor(fl.floor)}
                        onChange={(e) => setFloorPrice(fl.floor, "daily", e.target.value)}
                        className={`w-16 px-2 py-1 rounded-lg border text-[11px] font-mono bg-[var(--card)] ${
                          Number(dailyOfFloor(fl.floor)) !== Number(dailyRate) ? "border-emerald-500" : "border-[var(--border)]"
                        }`}
                      />
                      </>)}
                      {floorRoomEdited(fl.floor) && (
                        <button
                          type="button"
                          onClick={() => setFloorRooms((p) => { const n = { ...p }; delete n[fl.floor]; return n; })}
                          className="text-[10px] text-[var(--muted)] hover:text-[var(--foreground)] underline shrink-0 cursor-pointer"
                        >
                          คืนค่าเริ่มต้น
                        </button>
                      )}
                    </div>
                    </div>
                  ))}
                </div>
                {dupNumbers.length > 0 && (
                  <div className="text-[11px] text-rose-600 dark:text-rose-400">
                    เลขห้องซ้ำกัน ({dupNumbers.slice(0, 5).join(", ")}{dupNumbers.length > 5 ? " …" : ""}) — ตั้งคำนำหน้าแต่ละชั้นให้ต่างกัน
                  </div>
                )}
                {batchSkipped > 0 && (
                  <div className="text-[11px] text-amber-600 dark:text-amber-400">
                    ข้าม {batchSkipped} ห้องที่มีอยู่แล้ว (ไม่เขียนทับ)
                  </div>
                )}
                {batchPlan.length > MAX_BATCH && (
                  <div className="text-[11px] text-rose-600 dark:text-rose-400">
                    สร้างได้ครั้งละไม่เกิน {MAX_BATCH} ห้อง
                  </div>
                )}
              </div>
            </div>
          )}

          {/* โหมดหลายห้อง: ประเภท/ราคาตั้งในแถวของแต่ละชั้นแล้ว — ไม่ต้องมีช่องรวม (ผู้ใช้ขอ 2026-12-04) */}
          {mode === "single" && (
          <>
            {canPickRoomRental && (
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">ปล่อยเช่าแบบ *</label>
                <RentalSegment size="md" value={singleRental} onChange={setSingleRental} />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-[var(--muted)] mb-1">ประเภทห้อง *</label>
              <select
                value={type}
                onChange={(e) => handleTypeChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] font-semibold cursor-pointer"
              >
                {activeRoomTypes.map((rt) => (
                  <option key={rt.id} value={rt.name}>
                    {rt.name} ({showMonthly ? `฿${Number(rt.monthlyRate || 0).toLocaleString()} / ด.` : `฿${Number(rt.dailyRate || 0).toLocaleString()} / คืน`})
                  </option>
                ))}
              </select>
            </div>

            <div className={showMonthly && showDaily ? "grid grid-cols-2 gap-3" : "grid grid-cols-1 gap-3"}>
              {showMonthly && (
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">ค่าเช่ารายเดือน (บาท) *</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={monthlyRate}
                  placeholder="0"
                  onChange={(e) => setMonthlyRate(e.target.value === "" ? "" : Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs font-bold text-emerald-600 dark:text-emerald-400"
                />
              </div>
              )}

              {showDaily && (
              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">ค่าเช่ารายวัน (บาท)</label>
                <input
                  type="number"
                  min="0"
                  value={dailyRate}
                  placeholder="0"
                  onChange={(e) => setDailyRate(e.target.value === "" ? "" : Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                />
              </div>
              )}
            </div>

          </>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-[var(--muted)] hover:bg-[var(--subtle)]"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (mode === "single" && Boolean(singleDup)) || (mode === "batch" && (batchNew.length === 0 || batchPlan.length > MAX_BATCH || dupNumbers.length > 0))}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-500/20 disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting
                ? "กำลังบันทึก..."
                : mode === "batch"
                ? `บันทึกห้องพัก ${batchNew.length} ห้อง`
                : "บันทึกห้องพัก"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** ปุ่มเลือกประเภทการเช่าของห้อง: รายเดือน / รายวัน / ได้ทั้งคู่ (2026-12-23) */
function RentalSegment({ value, onChange, size = "sm" }: { value: RentalMode; onChange: (v: RentalMode) => void; size?: "sm" | "md" }) {
  const tone: Record<RentalMode, string> = {
    monthly: "bg-emerald-600 text-white shadow-sm",
    daily: "bg-blue-600 text-white shadow-sm",
    both: "bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-900 shadow-sm",
  };
  return (
    <div className={`inline-flex rounded-lg bg-[var(--subtle)] border border-[var(--border)] p-0.5 ${size === "md" ? "w-full" : ""}`}>
      {ROOM_RENTAL_OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={`${size === "md" ? "flex-1 py-1.5 text-xs" : "px-2.5 py-1 text-[11px]"} rounded-md font-semibold transition cursor-pointer ${
            value === o.id ? tone[o.id] : "text-[var(--muted)] hover:text-[var(--foreground)]"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
