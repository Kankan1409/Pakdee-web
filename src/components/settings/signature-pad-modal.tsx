"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, X } from "lucide-react";

/**
 * กรอบเซ็นชื่อบนหน้าจอ (เมาส์ / นิ้ว / ปากกา) → ได้รูป PNG พื้นหลังโปร่งใส ตัดขอบพอดีลายเซ็น
 * ใช้เซ็นลายเซ็นเจ้าของหอเก็บไว้ในตั้งค่า แล้วระบบดึงไปใช้บนสัญญา/ใบเสร็จ
 */
export function SignaturePadModal({
  open,
  title,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onSave: (dataUrl: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  const setup = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    setHasDrawn(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(setup);
    // กันหน้าจอเลื่อนตามนิ้วตอนเซ็นบนมือถือ
    const canvas = canvasRef.current;
    const block = (e: TouchEvent) => e.preventDefault();
    canvas?.addEventListener("touchstart", block, { passive: false });
    canvas?.addEventListener("touchmove", block, { passive: false });
    return () => {
      cancelAnimationFrame(id);
      canvas?.removeEventListener("touchstart", block);
      canvas?.removeEventListener("touchmove", block);
    };
  }, [open, setup]);

  if (!open) return null;

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    if (!hasDrawn) setHasDrawn(true);
  };
  const onUp = () => {
    drawing.current = false;
  };

  // ตัดพื้นที่ว่างรอบลายเซ็นออก เพื่อให้วางบนสัญญาได้พอดี
  const exportTrimmed = (): string => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return canvas.toDataURL("image/png");
    const pad = 12;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width, maxX + pad) - sx;
    const sh = Math.min(height, maxY + pad) - sy;
    const out = document.createElement("canvas");
    out.width = sw;
    out.height = sh;
    out.getContext("2d")!.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return out.toDataURL("image/png");
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/70" onClick={onClose} />
      <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-3xl p-5 shadow-2xl z-10 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm">{title}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="text-xs text-slate-500">ใช้เมาส์ นิ้ว หรือปากกา เซ็นชื่อในกรอบด้านล่าง</div>
        <div className="relative">
          <canvas
            ref={canvasRef}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onPointerLeave={onUp}
            style={{ touchAction: "none", overscrollBehavior: "contain", userSelect: "none" }}
            className="w-full h-48 rounded-2xl border-2 border-dashed border-emerald-300 dark:border-emerald-800 bg-slate-50 dark:bg-slate-950 cursor-crosshair"
          />
          {!hasDrawn && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-slate-300 dark:text-slate-700 text-xs">
              ✍️ เซ็นชื่อที่นี่
            </div>
          )}
        </div>
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={setup}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> ล้าง
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={!hasDrawn}
              onClick={() => onSave(exportTrimmed())}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              ใช้ลายเซ็นนี้
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
