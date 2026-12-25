"use client";

import React from "react";

/** ชิ้นส่วนที่ใช้ร่วมกันของตาราง log ในหน้าผู้ดูแลระบบ (log dev + log ลูกค้า) */

export const CUSTOMER_ACTION_TH: Record<string, string> = {
  CREATE: "สร้าง",
  UPDATE: "แก้ไข",
  DELETE: "ลบ",
  SEND: "ส่ง LINE",
  PAYMENT: "รับชำระ",
  VERIFY: "ตรวจสลิป",
  RESET: "รีเซ็ตระบบ",
};
export const CUSTOMER_ENTITY_TH: Record<string, string> = {
  SETTINGS: "ตั้งค่าหอพัก",
  CONTRACT: "สัญญาเช่า",
  ROOM: "ห้องพัก",
  TENANT: "ผู้เช่า",
  INVOICE: "ใบแจ้งหนี้",
  METER: "มิเตอร์",
  REPAIR: "แจ้งซ่อม",
  PROPERTY: "สาขา",
  SYSTEM: "ทั้งระบบ",
};

/** ค่าใน "ดูค่าที่เปลี่ยน": ว่าง → (ว่าง) · JSON แบบเก่าที่ถูกตัดท้าย (อ่านไม่ออก) → ข้อความแทน */
export const showChangeValue = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (!s) return "(ว่าง)";
  if (/^[[{]/.test(s) && /"\w+":/.test(s)) return "(บันทึกแบบเก่า — ดูรายละเอียดไม่ได้)";
  return s;
};

/** แบ่งหน้าตาราง: "แสดง 1–20 จาก 135" + ก่อนหน้า / เลขหน้า / ถัดไป + จำนวนต่อหน้า */
export function Pager({
  total,
  page,
  size,
  onPage,
  onSize,
}: {
  total: number;
  page: number;
  size: number;
  onPage: (p: number) => void;
  onSize: (n: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const cur = Math.min(page, pages);
  if (total === 0) return null;
  // เลขหน้าที่แสดง: หน้าแรก, รอบ ๆ หน้าปัจจุบัน, หน้าสุดท้าย
  const nums = Array.from(new Set([1, cur - 1, cur, cur + 1, pages].filter((n) => n >= 1 && n <= pages))).sort((a, b) => a - b);
  const btn = "min-w-[32px] h-8 px-2 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
  return (
    <div className="px-4 py-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2 text-[var(--muted)]">
        แสดง {(cur - 1) * size + 1}–{Math.min(cur * size, total)} จาก {total.toLocaleString()} รายการ
        <select
          value={size}
          onChange={(e) => onSize(Number(e.target.value))}
          className="px-2 py-1 rounded-lg bg-[var(--subtle)] border border-[var(--border)] cursor-pointer"
        >
          {[20, 50, 100].map((n) => (
            <option key={n} value={n}>
              {n} / หน้า
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-1">
        <button className={btn + " border-[var(--border)]"} disabled={cur <= 1} onClick={() => onPage(cur - 1)}>
          ‹ ก่อนหน้า
        </button>
        {nums.map((n, i) => (
          <React.Fragment key={n}>
            {i > 0 && n - nums[i - 1] > 1 && <span className="px-1 text-[var(--muted)]">…</span>}
            <button
              className={btn + (n === cur ? " bg-emerald-600 border-emerald-600 text-white" : " border-[var(--border)]")}
              onClick={() => onPage(n)}
            >
              {n}
            </button>
          </React.Fragment>
        ))}
        <button className={btn + " border-[var(--border)]"} disabled={cur >= pages} onClick={() => onPage(cur + 1)}>
          ถัดไป ›
        </button>
      </div>
    </div>
  );
}

/** วันที่ (เวลาไทย) ของ log เป็น yyyy-mm-dd */
export const bkkDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
export const inDateRange = (iso: string, from: string, to: string) => {
  const d = bkkDay(iso);
  return (!from || d >= from) && (!to || d <= to);
};

export function Badge({ tone, children }: { tone: "ok" | "warn" | "muted" | "info" | "danger"; children: React.ReactNode }) {
  const cls = {
    ok: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    warn: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
    muted: "bg-[var(--subtle)] text-[var(--muted)] border-[var(--border)]",
    info: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
    danger: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
  }[tone];
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cls}`}>{children}</span>;
}

/** เลือกช่วงวันที่ (ว่าง = ไม่จำกัด) + ปุ่มลัด */
export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-[var(--muted)]">วันที่</span>
      <input
        type="date"
        value={from}
        max={to || undefined}
        onChange={(e) => onChange(e.target.value, to)}
        className="px-2.5 py-1.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs"
      />
      <span className="text-[var(--muted)]">ถึง</span>
      <input
        type="date"
        value={to}
        min={from || undefined}
        onChange={(e) => onChange(from, e.target.value)}
        className="px-2.5 py-1.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs"
      />
      {[
        ["วันนี้", 0],
        ["7 วัน", 6],
        ["30 วัน", 29],
      ].map(([label, back]) => (
        <button
          key={String(label)}
          type="button"
          onClick={() => {
            const today = bkkDay(new Date().toISOString());
            const start = new Date(`${today}T00:00:00Z`);
            start.setUTCDate(start.getUTCDate() - Number(back));
            onChange(start.toISOString().slice(0, 10), today);
          }}
          className="px-2 py-1.5 rounded-lg border border-[var(--border)] text-[11px] font-semibold cursor-pointer hover:bg-[var(--subtle)]"
        >
          {label}
        </button>
      ))}
      {(from || to) && (
        <button
          type="button"
          onClick={() => onChange("", "")}
          className="px-2 py-1.5 rounded-lg text-[11px] text-rose-600 cursor-pointer"
        >
          ล้าง
        </button>
      )}
    </div>
  );
}
