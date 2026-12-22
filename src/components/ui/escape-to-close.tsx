"use client";

import { useEffect } from "react";

/**
 * กด Esc = ปิดป๊อปอัปที่อยู่บนสุด (ผู้ใช้ขอ 2026-12-22) — ใส่ไว้ที่ src/app/layout.tsx ครั้งเดียว ใช้ได้ทุกหน้า
 *
 * ป๊อปอัปในแอปมีหลายสิบตัว แต่ละตัวทำเอง (div "fixed inset-0") จึงไม่แก้ทีละไฟล์ แต่หา "ป๊อปอัปบนสุด"
 * แล้วกดปุ่มปิดของมันเอง → ปิดแบบเดียวกับที่ผู้ใช้กดเอง (ไม่ข้ามเงื่อนไข เช่น ปุ่มปิดที่ถูกปิดไว้ตอนกำลังบันทึก)
 *
 * ปุ่มปิดที่หา (ตามลำดับ): data-modal-close → ปุ่มไอคอน X / ✕ / aria-label หรือ title ว่า "ปิด" →
 * ปุ่มที่เขียนว่า "ปิด" → ปุ่มที่เขียนว่า "ยกเลิก" → ไม่เจอ = กดที่พื้นหลังของป๊อปอัป (ตัวที่ปิดเมื่อกดพื้นหลัง)
 * ป๊อปอัปที่จัดการ Esc เองอยู่แล้ว ให้เรียก e.preventDefault() — ตัวนี้จะไม่ทำซ้ำ (ไม่ปิดทีเดียว 2 ชั้น)
 */

const X_ICON_PATH = "M18 6 6 18"; // เส้นของไอคอน X (lucide) — ไอคอนอื่นอย่าง XCircle ใช้เส้นคนละแบบ

function isShown(el: HTMLElement): boolean {
  if (!el.isConnected || el.getClientRects().length === 0) return false;
  const st = window.getComputedStyle(el);
  return st.display !== "none" && st.visibility !== "hidden" && st.pointerEvents !== "none" && Number(st.opacity) > 0;
}

function isOverlay(el: Element): el is HTMLElement {
  return el instanceof HTMLElement && el.classList.contains("fixed") && el.classList.contains("inset-0");
}

/** ป๊อปอัปบนสุด: z-index มากสุด · เท่ากัน = ตัวที่อยู่ท้ายสุดในหน้า (เปิดทีหลัง) */
function topmostOverlay(): HTMLElement | null {
  const list = Array.from(document.querySelectorAll<HTMLElement>("div.fixed.inset-0")).filter(isShown);
  let best: HTMLElement | null = null;
  let bestZ = -Infinity;
  for (const el of list) {
    const z = Number.parseInt(window.getComputedStyle(el).zIndex, 10);
    const zv = Number.isFinite(z) ? z : 0;
    if (zv >= bestZ) {
      best = el;
      bestZ = zv;
    }
  }
  return best;
}

function findCloseButton(overlay: HTMLElement): HTMLElement | null {
  const buttons = Array.from(overlay.querySelectorAll<HTMLElement>("button, [role='button']")).filter((b) => {
    if ((b as HTMLButtonElement).disabled || b.getAttribute("aria-disabled") === "true") return false;
    // ปุ่มของป๊อปอัปซ้อนข้างใน (ถ้ามี) ไม่นับ
    const owner = b.parentElement?.closest("div.fixed.inset-0");
    if (owner !== overlay) return false;
    return isShown(b);
  });
  const label = (b: HTMLElement) => `${b.getAttribute("aria-label") || ""} ${b.getAttribute("title") || ""}`.trim();
  const text = (b: HTMLElement) => (b.textContent || "").replace(/\s+/g, " ").trim();

  const explicit = buttons.find((b) => b.hasAttribute("data-modal-close"));
  if (explicit) return explicit;

  const iconClose = buttons.find((b) => {
    const t = text(b);
    if (/^[✕×✖]?\s*(ปิด|close)?$/i.test(t) && /[✕×✖]/.test(t)) return true;
    if (/(^|\s)(ปิด|close)(\s|$|หน้าต่าง|รูป)/i.test(label(b)) && t.length <= 12) return true;
    return t.length <= 3 && !!b.querySelector(`path[d^="${X_ICON_PATH}"]`);
  });
  if (iconClose) return iconClose;

  const closeText = buttons.find((b) => /^(✕|×)?\s*(ปิด|ปิดหน้าต่าง|close)$/i.test(text(b)));
  if (closeText) return closeText;

  const cancelText = buttons.find((b) => /^(ยกเลิก|cancel)$/i.test(text(b)));
  return cancelText || null;
}

export function EscapeToClose() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      // รอให้ตัวที่จัดการ Esc เองทำก่อน (ถ้าทำแล้วจะ preventDefault)
      setTimeout(() => {
        if (e.defaultPrevented) return;
        const overlay = topmostOverlay();
        if (!overlay) return;
        const btn = findCloseButton(overlay);
        if (btn) {
          btn.click();
          return;
        }
        // ไม่มีปุ่มปิด: กดที่พื้นหลัง (ป๊อปอัปที่ปิดเมื่อกดนอกกล่อง จะปิดเอง · ตัวที่ไม่ได้ทำไว้ = ไม่มีอะไรเกิดขึ้น)
        if (isOverlay(overlay)) overlay.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }, 0);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return null;
}
