"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, MapPin } from "lucide-react";
import {
  ThaiAddressParts,
  composeThaiAddress,
  isBangkok,
  parseThaiAddress,
} from "@/lib/thai-address";

interface ThaiAddressFieldsProps {
  /** ที่อยู่แบบข้อความเดียว (ค่าที่เก็บในฐานข้อมูล) */
  value: string;
  onChange: (address: string) => void;
  /** คลาสของช่องกรอก */
  inputClassName: string;
  labelClassName: string;
  /** ช่องที่ผิด → คลาสขอบแดง (key = "address.<ช่อง>") */
  errorClass?: (key: string) => string;
  /** แสดงเครื่องหมาย * ที่ช่องบังคับ */
  showRequired?: boolean;
  /** หัวข้อกล่อง (เช่น "ที่อยู่ของหอพัก") */
  title?: string;
  /** หน้าต่างแคบ (ป๊อปอัป) → ลดระยะห่าง */
  compact?: boolean;
}

/** ช่องกรอกที่อยู่แยกละเอียด — ประกอบเป็นข้อความเดียวส่งกลับทาง onChange */
export function ThaiAddressFields({
  value,
  onChange,
  inputClassName,
  labelClassName,
  errorClass = () => "",
  showRequired = false,
  compact = false,
  title = "ที่อยู่",
}: ThaiAddressFieldsProps) {
  const [parts, setParts] = useState<ThaiAddressParts>(() => parseThaiAddress(value));
  const lastSent = useRef(value);

  // ค่าเปลี่ยนจากภายนอก (เช่น สลับสาขา) → แยกใหม่ · ค่าที่เราส่งออกเองไม่ต้องแยก (กันช่องว่างท้ายคำหายตอนพิมพ์)
  useEffect(() => {
    if (value !== lastSent.current) {
      lastSent.current = value;
      setParts(parseThaiAddress(value));
    }
  }, [value]);

  const set = (key: keyof ThaiAddressParts, v: string) => {
    const next = { ...parts, [key]: v };
    setParts(next);
    const composed = composeThaiAddress(next);
    lastSent.current = composed;
    onChange(composed);
  };

  const bkk = isBangkok(parts.province);
  const req = showRequired ? <span className="text-rose-500"> *</span> : null;
  const field = (
    key: keyof ThaiAddressParts,
    label: string,
    span: string,
    opts: { placeholder?: string; required?: boolean; maxLength?: number; numeric?: boolean } = {},
  ) => (
    <div className={span}>
      <label className={labelClassName}>
        {label}
        {opts.required && req}
      </label>
      <input
        type="text"
        inputMode={opts.numeric ? "numeric" : undefined}
        maxLength={opts.maxLength ?? 60}
        placeholder={opts.placeholder}
        value={parts[key]}
        onChange={(e) => set(key, opts.numeric ? e.target.value.replace(/\D/g, "") : e.target.value)}
        className={`${inputClassName} ${opts.numeric ? "font-mono tracking-wider" : ""} ${errorClass(`address.${key}`)}`}
      />
    </div>
  );

  // ตาราง 6 คอลัมน์: [บ้านเลขที่ 2 | หมู่ 1 | ซอย 3] [ถนน 3 | ตำบล 3] [อำเภอ 2 | จังหวัด 2 | รหัสไปรษณีย์ 2]
  return (
    <div className={`rounded-2xl border border-[var(--border)] bg-[var(--subtle)]/40 ${compact ? "p-3" : "p-4"} space-y-3`}>
      <div className="flex items-center gap-2">
        <span className="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
          <MapPin className="w-3.5 h-3.5" />
        </span>
        <span className="text-xs font-bold text-[var(--foreground)]">{title}</span>
      </div>

      <div className={`grid grid-cols-2 sm:grid-cols-6 ${compact ? "gap-2" : "gap-3"}`}>
        {field("houseNo", "บ้านเลขที่", "col-span-1 sm:col-span-2", { placeholder: "เช่น 182/35", required: true, maxLength: 40 })}
        {field("moo", "หมู่", "col-span-1", { placeholder: "3", maxLength: 10 })}
        {field("soi", "ซอย", "col-span-2 sm:col-span-3", { placeholder: "เช่น สุขุมวิท 71" })}
        {field("road", "ถนน", "col-span-2 sm:col-span-3", { placeholder: "เช่น สุขุมวิท" })}
        {field("subdistrict", bkk ? "แขวง" : "ตำบล / แขวง", "col-span-1 sm:col-span-3", { placeholder: bkk ? "เช่น พระโขนงเหนือ" : "เช่น ในเมือง", required: true })}
        {field("district", bkk ? "เขต" : "อำเภอ / เขต", "col-span-1 sm:col-span-2", { placeholder: bkk ? "เช่น วัฒนา" : "เช่น เมือง", required: true })}
        {field("province", "จังหวัด", "col-span-1 sm:col-span-2", { placeholder: "เช่น ขอนแก่น", required: true })}
        {field("postalCode", "รหัสไปรษณีย์", "col-span-1 sm:col-span-2", { placeholder: "10110", required: true, maxLength: 5, numeric: true })}
      </div>

      {value && (
        <div className="flex items-start gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--card)] px-3 py-2">
          <FileText className="w-3.5 h-3.5 text-[var(--muted)] shrink-0 mt-0.5" />
          <div className="text-[11px] leading-snug min-w-0">
            <div className="text-[10px] text-[var(--muted)]">แสดงในเอกสาร</div>
            <div className="text-[var(--foreground)] break-words">{value}</div>
          </div>
        </div>
      )}
    </div>
  );
}
