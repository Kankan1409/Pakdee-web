"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loader2, RefreshCw, Smartphone } from "lucide-react";
import { requestBilling } from "@/lib/billing-client";

interface Link {
  id: string;
  qr: string;
  expiresAt: string;
}

const POLL_MS = 3000;
const WIDE = "(min-width: 768px)";
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

/**
 * ซื้อในคอม แต่สลิปอยู่ในมือถือ → สแกน QR นี้แล้วส่งสลิปจากมือถือได้เลย (ผู้ใช้ขอ 2026-12-24)
 * หน้าคอมถามผลเองทุก 3 วินาที · จอเล็ก (มือถือ) ไม่แสดง เพราะแนบในเครื่องได้อยู่แล้ว
 */
export function PhoneSlip({
  plan,
  period,
  onPaid,
}: {
  plan: string;
  period: string;
  onPaid: (r: { plan: string; expiresAt: string }) => void;
}) {
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => false);
  const [link, setLink] = useState<Link | null>(null);
  const [problem, setProblem] = useState("");
  const [expired, setExpired] = useState(false);
  const [state, setState] = useState<"waiting" | "checking" | "stuck">("waiting");
  const [slipError, setSlipError] = useState("");
  const onPaidRef = useRef(onPaid);
  useEffect(() => {
    onPaidRef.current = onPaid;
  });

  const create = useCallback(async () => {
    try {
      const r = await requestBilling("slipLink", { plan, period });
      setProblem("");
      setSlipError("");
      setExpired(false);
      setState("waiting");
      setLink(r);
    } catch (e: any) {
      setProblem(e.message);
    }
  }, [plan, period]);

  useEffect(() => {
    if (!wide) return;
    const timer = setTimeout(() => void create(), 0);
    return () => clearTimeout(timer);
  }, [wide, create]);

  useEffect(() => {
    if (!wide || !link) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = new Date(link.expiresAt).getTime();
    const loop = async () => {
      try {
        const r = await requestBilling("slipLinkStatus", { id: link.id });
        if (stopped) return;
        if (r.state === "paid") {
          onPaidRef.current({ plan: r.plan, expiresAt: r.paidUntil });
          return;
        }
        setState(r.state);
        setSlipError(r.error || "");
      } catch {
        // เน็ตหลุด = ลองใหม่รอบหน้า
      }
      if (stopped) return;
      if (Date.now() > end) setExpired(true);
      // สลิปที่ส่งทันก่อนหมดเวลายังตรวจอยู่ → ถามต่ออีก 1 นาที
      if (Date.now() < end + 60_000) timer = setTimeout(loop, POLL_MS);
    };
    timer = setTimeout(loop, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [wide, link]);

  if (!wide) return null;

  return (
    <div className="rounded-xl border border-[var(--border)] p-3 space-y-2">
      <div className="flex items-center justify-center gap-1.5 text-sm font-bold">
        <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> ส่งสลิปจากมือถือ
      </div>
      {problem ? (
        <p className="py-4 text-center leading-relaxed text-[var(--muted)]">{problem}</p>
      ) : state === "stuck" ? (
        <p role="alert" className="py-4 text-center font-semibold leading-relaxed text-amber-700 dark:text-amber-300">
          รับสลิปแล้ว แต่ยังเปิดแพ็กเกจไม่สำเร็จ ไม่ต้องโอนซ้ำ กรุณาติดต่อทีมงาน PAKDEE พร้อมสลิป
        </p>
      ) : (
        <>
          <div className="relative mx-auto h-44 w-44 overflow-hidden rounded-lg bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {link && <img src={link.qr} alt="QR เปิดหน้าส่งสลิปในมือถือ" className={`h-full w-full ${expired || state === "checking" ? "opacity-10" : ""}`} />}
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-700">
              {expired && state !== "checking" ? (
                <>
                  <span className="text-sm font-bold">QR หมดเวลาแล้ว</span>
                  <button type="button" onClick={() => void create()} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 font-bold text-white cursor-pointer">
                    <RefreshCw className="w-3.5 h-3.5" /> สร้างใหม่
                  </button>
                </>
              ) : (
                (!link || state === "checking") && <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
              )}
            </div>
          </div>
          <p role="status" className="text-center leading-relaxed text-[var(--muted)]">
            {state === "checking" ? "ได้รับสลิปแล้ว กำลังตรวจ" : "สแกนด้วยกล้องมือถือ แล้วเลือกรูปสลิป"}
          </p>
          {slipError && state !== "checking" && (
            <div role="alert" className="rounded-lg bg-rose-500/10 p-2 font-semibold leading-relaxed text-rose-600 dark:text-rose-400">
              สลิปจากมือถือไม่ผ่าน: {slipError}
            </div>
          )}
        </>
      )}
    </div>
  );
}
