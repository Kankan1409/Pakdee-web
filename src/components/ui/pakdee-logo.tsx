"use client";

import React from "react";

interface PakdeeLogoProps {
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  showText?: boolean;
  subtitle?: string;
  className?: string;
  variant?: "light" | "dark" | "default";
  /** ป้ายต่อท้ายคำว่า PAKDEE เช่น แพ็กเกจที่ใช้อยู่ (ต้องเปิด showText) */
  badge?: React.ReactNode;
}

/**
 * โลโก้ PAKDEE — ลายเส้นอาคาร + ตัวอักษรฟอนต์มีเชิง สีเขียวป่า
 * ให้เข้าชุดกับหน้าเข้าสู่ระบบ (ผู้ใช้ขอ 2026-12-23) · props เดิมใช้ได้เหมือนเดิม
 */
export function PakdeeLogo({
  size = "md",
  showText = false,
  subtitle = "ระบบบริหารจัดการหอพัก & อพาร์ตเมนต์",
  className = "",
  variant = "default",
  badge,
}: PakdeeLogoProps) {
  const dimMap = {
    xs: { box: "w-7 h-7", fontTitle: "text-sm", fontSub: "text-[9px]" },
    sm: { box: "w-9 h-9", fontTitle: "text-lg", fontSub: "text-[10px]" },
    md: { box: "w-11 h-11", fontTitle: "text-xl", fontSub: "text-[11px]" },
    lg: { box: "w-14 h-14", fontTitle: "text-2xl", fontSub: "text-xs" },
    xl: { box: "w-20 h-20", fontTitle: "text-3xl", fontSub: "text-sm" },
  };
  const dim = dimMap[size] || dimMap.md;
  const ink = variant === "light" ? "text-emerald-600" : "text-emerald-600 dark:text-emerald-300";

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 40 40"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`${dim.box} shrink-0 ${ink}`}
        role="img"
        aria-label="PAKDEE"
      >
        <path d="M6 36h28M9 36V12h12v24M21 36V5h10v31" />
        <path d="M12 16h2M16 16h2M12 21h2M16 21h2M12 26h2M16 26h2M24 9h2M27 9h1.5M24 14h2M27 14h1.5M24 19h2M27 19h1.5M24 24h2M27 24h1.5M14 36v-5h3v5M25 36v-6h3v6" />
      </svg>

      {showText && (
        <div className="flex flex-col leading-tight min-w-0">
          <span className="flex items-center gap-1.5">
            <span className={`font-bold tracking-wide ${ink} ${dim.fontTitle}`} style={{ fontFamily: "var(--font-serif-th)" }}>
              PAKDEE
            </span>
            {badge}
          </span>
          {subtitle && (
            <span
              className={`truncate ${variant === "light" ? "text-slate-600" : "text-slate-600 dark:text-slate-400"} ${dim.fontSub}`}
            >
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
