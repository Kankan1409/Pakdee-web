"use client";

import React from "react";
import { useAuth } from "@/lib/auth-context";

/**
 * แถบเตือนบนสุดของหน้าเว็บ ตอน dev เข้าบัญชีลูกค้าแทน (หน้าผู้ดูแลระบบ → "เข้าบัญชีนี้")
 * กันลืมว่ากำลังอยู่ในบัญชีลูกค้า + ปุ่มออก (ล้างกุญแจชั่วคราวออกจากเครื่อง)
 */
export function ImpersonationBanner() {
  const { currentUser, logout } = useAuth();
  const dev = currentUser?.impersonatedBy;
  if (!dev) return null;
  return (
    <div className="fixed top-0 inset-x-0 z-[10000] flex items-center justify-center gap-3 px-4 py-1.5 bg-amber-500 text-amber-950 text-xs font-semibold shadow-md">
      <span>
        🛠 ผู้ดูแลระบบ <b>{dev}</b> กำลังใช้งานบัญชีของ <b>{currentUser?.name}</b> ({currentUser?.id}) — ทุกการแก้ไขบันทึกว่า dev ทำแทน
      </span>
      <button
        type="button"
        onClick={() => {
          logout();
          window.location.href = "/developer";
        }}
        className="px-2.5 py-0.5 rounded-lg bg-amber-950 text-amber-50 font-bold cursor-pointer"
      >
        ออกจากบัญชีลูกค้า
      </button>
    </div>
  );
}
