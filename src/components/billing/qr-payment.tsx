"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Download, Loader2, RefreshCw } from "lucide-react";
import { requestBilling } from "@/lib/billing-client";

/** QR ที่เซิร์ฟเวอร์สร้างให้ 1 ใบ (src/lib/plan-charge.ts) */
export interface QrCharge {
  id: string;
  qr: string;
  amount: number;
  expiresAt: string;
  /** โหมดทดสอบของ Beam: ลิงก์หน้าจำลองการจ่าย */
  testUrl?: string;
}

type Phase = "waiting" | "received" | "opening" | "failed" | "expired";

const STEPS = ["รอสแกนจ่าย", "ได้รับเงินแล้ว", "เปิดแพ็กเกจ"];
const POLL_MS = 3000;
/** ให้เห็นแต่ละขั้นก่อนขึ้นหน้าสำเร็จ */
const STEP_MS = 900;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * จ่ายด้วย QR แล้วรอผลอัตโนมัติ ไม่ต้องแนบสลิป (ผู้ใช้ขอ 2026-12-24)
 * ปิดหน้านี้ไปหลังจ่ายก็ได้ — Beam แจ้งเซิร์ฟเวอร์เอง แพ็กเกจเปิดให้เหมือนกัน
 */
export function QrPayment({
  charge,
  test,
  onPaid,
  onRenew,
  onUseSlip,
}: {
  charge: QrCharge;
  test: "mock" | "playground" | null;
  onPaid: (r: { plan: string; expiresAt: string }) => void;
  onRenew: () => void;
  /** สลับไปแนบสลิป — แสดงเฉพาะตอนยังไม่พบเงินเข้า (กันจ่ายซ้ำ) · ไม่ส่งมา = แนบสลิปไม่ได้ */
  onUseSlip?: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("waiting");
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState("");
  const [slow, setSlow] = useState(false);
  const finished = useRef(false);
  const onPaidRef = useRef(onPaid);
  useEffect(() => {
    onPaidRef.current = onPaid;
  });

  /** ถามผล 1 ครั้ง · true = จบแล้ว ไม่ต้องถามต่อ */
  const check = useCallback(
    async (force = false): Promise<boolean> => {
      if (finished.current) return true;
      const r = await requestBilling("chargeStatus", { id: charge.id, force });
      if (finished.current) return true;
      if (r.state === "paid") {
        finished.current = true;
        setPhase("received");
        await wait(STEP_MS);
        setPhase("opening");
        await wait(STEP_MS);
        onPaidRef.current({ plan: r.plan, expiresAt: r.paidUntil });
        return true;
      }
      if (r.state === "received") setPhase("opening");
      else if (r.state === "failed" || r.state === "expired") {
        setPhase(r.state);
        return r.state === "failed";
      }
      return false;
    },
    [charge.id]
  );

  // ถามผลทุก 3 วินาที + ทันทีที่กลับมาจากแอปธนาคาร
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const giveUpAt = new Date(charge.expiresAt).getTime() + 5 * 60_000;
    const loop = async () => {
      const end = await check().catch(() => false); // เน็ตหลุด = ลองใหม่รอบหน้า
      if (!stopped && !end && Date.now() < giveUpAt) timer = setTimeout(loop, POLL_MS);
    };
    timer = setTimeout(loop, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check(true).catch(() => false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [charge.id, charge.expiresAt, check]);

  // เวลาที่เหลือของ QR
  useEffect(() => {
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((new Date(charge.expiresAt).getTime() - Date.now()) / 1000)));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [charge.expiresAt]);

  // เงินเข้าแล้วแต่เปิดแพ็กเกจนานผิดปกติ
  useEffect(() => {
    if (phase !== "opening") return;
    const timer = setTimeout(() => setSlow(true), 20_000);
    return () => clearTimeout(timer);
  }, [phase]);

  const checkNow = async () => {
    setChecking(true);
    setNote("");
    try {
      const end = await check(true);
      if (!end) setNote("ยังไม่พบเงินเข้า ถ้าเพิ่งจ่าย รอสักครู่ ระบบตรวจให้เองเรื่อย ๆ");
    } catch (e: any) {
      setNote(e.message);
    } finally {
      setChecking(false);
    }
  };

  const simulate = async () => {
    setChecking(true);
    setNote("");
    try {
      await requestBilling("chargeSimulate", { id: charge.id });
      await check(true);
    } catch (e: any) {
      setNote(e.message);
    } finally {
      setChecking(false);
    }
  };

  const qrDead = phase === "expired" || phase === "failed" || (phase === "waiting" && secondsLeft === 0);
  const step = phase === "received" ? 1 : phase === "opening" ? 2 : 0;

  return (
    <div className="space-y-4">
      {test && (
        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-center font-semibold">
          โหมดทดสอบ ไม่ใช่ QR จ่ายเงินจริง
        </div>
      )}

      {step > 0 ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <Loader2 className="w-12 h-12 text-emerald-600 animate-spin motion-reduce:animate-none" />
          <div className="text-base font-bold">{step === 1 ? "ได้รับเงินแล้ว" : "กำลังเปิดแพ็กเกจให้คุณ"}</div>
          {slow && (
            <div className="text-[var(--muted)] leading-relaxed">
              ได้รับเงินแล้ว แต่เปิดแพ็กเกจช้ากว่าปกติ ระบบกำลังลองใหม่ให้เอง ไม่ต้องจ่ายซ้ำ
              <br />
              ถ้ายังไม่เปิด แจ้งทีมงาน PAKDEE พร้อมเลข {charge.id}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 p-4 rounded-xl bg-white border border-[var(--border)] text-slate-700">
          <div className="relative">
            <img src={charge.qr} alt="QR พร้อมเพย์สำหรับรายการนี้" className={`w-52 h-52 object-contain ${qrDead ? "opacity-10" : ""}`} />
            {qrDead && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
                <div className="text-sm font-bold">{phase === "failed" ? "จ่ายไม่สำเร็จ" : "QR หมดเวลาแล้ว"}</div>
                <button type="button" onClick={onRenew} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer inline-flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" /> สร้าง QR ใหม่
                </button>
              </div>
            )}
          </div>
          {!qrDead && (
            <>
              <div className="text-sm">
                QR ใช้ได้อีก{" "}
                <span className="font-bold tabular-nums">
                  {secondsLeft === null ? "–" : `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`}
                </span>{" "}
                นาที
              </div>
              <a href={charge.qr} download="PAKDEE-QR.png" className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold underline underline-offset-4">
                <Download className="w-3.5 h-3.5" /> บันทึกรูป QR
              </a>
            </>
          )}
        </div>
      )}

      <ol className="grid grid-cols-3 gap-2 text-center" aria-live="polite">
        {STEPS.map((label, i) => {
          const done = i < step;
          const active = i === step && !qrDead;
          return (
            <li key={label} aria-current={active ? "step" : undefined} className={done || active ? "text-[var(--foreground)] font-semibold" : "text-[var(--muted)]"}>
              <span
                className={`mx-auto mb-1 w-7 h-7 rounded-full flex items-center justify-center border ${
                  done ? "bg-emerald-600 border-emerald-600 text-white" : active ? "border-emerald-600 text-emerald-600" : "border-[var(--border)]"
                }`}
              >
                {done ? <Check className="w-4 h-4" /> : active ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" /> : i + 1}
              </span>
              {label}
            </li>
          );
        })}
      </ol>

      {step === 0 && (
        <>
          <p className="text-center text-[var(--muted)] leading-relaxed">
            {qrDead
              ? "ถ้าจ่ายไปแล้ว ไม่ต้องจ่ายซ้ำ กดตรวจอีกครั้งด้านล่าง"
              : "สแกนหรืออัปโหลดรูป QR ในแอปธนาคาร จ่ายแล้วระบบเปิดแพ็กเกจให้เอง ไม่ต้องแนบสลิป"}
          </p>
          <button
            type="button"
            onClick={checkNow}
            disabled={checking}
            className="w-full py-2.5 rounded-xl border border-[var(--border)] hover:bg-[var(--subtle)] font-bold disabled:opacity-50 cursor-pointer"
          >
            {checking ? "กำลังตรวจ..." : "จ่ายแล้ว ตรวจอีกครั้ง"}
          </button>
          {test === "mock" && !qrDead && (
            <button type="button" onClick={simulate} disabled={checking} className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-900 font-bold disabled:opacity-50 cursor-pointer">
              จำลองว่าจ่ายแล้ว (ทดสอบ)
            </button>
          )}
          {test === "playground" && charge.testUrl && !qrDead && (
            <a href={charge.testUrl} target="_blank" rel="noreferrer" className="block w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-900 font-bold text-center">
              เปิดหน้าจำลองการจ่ายของ Beam
            </a>
          )}
          {note && (
            <div role="status" className="p-2.5 rounded-xl bg-[var(--subtle)] flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" /> {note}
            </div>
          )}
          {onUseSlip && <SlipLink onClick={onUseSlip} />}
        </>
      )}
    </div>
  );
}

export function SlipLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="w-full py-1 text-[var(--muted)] underline underline-offset-4 cursor-pointer">
      QR มีปัญหา? โอนแล้วแนบสลิปแทน
    </button>
  );
}
