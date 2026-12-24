"use client";

/**
 * หน้าส่งสลิปค่าแพ็กเกจจากมือถือ — เปิดจาก QR ในหน้าซื้อแพ็กเกจบนคอม ไม่ต้องเข้าสู่ระบบ (2026-12-24)
 * ตรวจผ่านแล้วหน้าคอมเปลี่ยนเป็น "ชำระเงินสำเร็จ" เอง
 */
import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, ImageUp, Loader2 } from "lucide-react";

interface LinkView {
  plan: string;
  period: "monthly" | "yearly";
  amount: number;
  state: "waiting" | "checking" | "paid" | "stuck";
  paidUntil: string | null;
}

async function callApi(body: Record<string, unknown>): Promise<LinkView> {
  const res = await fetch("/api/billing/slip-link", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "เกิดข้อผิดพลาด กรุณาลองใหม่");
  return data;
}

const planName = (p: string) => p.charAt(0).toUpperCase() + p.slice(1);
const thaiDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }) : "";

export default function PaySlipPage() {
  const token = String(useParams<{ token: string }>()?.token || "");
  const [view, setView] = useState<LinkView | null>(null);
  const [loadError, setLoadError] = useState("");
  const [slip, setSlip] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const v = await callApi({ action: "get", token });
    setView(v);
    return v;
  }, [token]);

  useEffect(() => {
    refresh().catch((e) => setLoadError(e.message));
  }, [refresh]);

  // กำลังตรวจอยู่ (เปิดหน้าซ้ำ / เน็ตหลุดระหว่างส่ง) → ถามผลต่อเอง
  const checking = !sending && view?.state === "checking";
  useEffect(() => {
    if (!checking) return;
    const timer = setInterval(() => void refresh().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, [checking, refresh]);

  const onPick = (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = ""; // เลือกรูปเดิมซ้ำได้
    if (!file) return;
    setError("");
    if (file.size > 5 * 1024 * 1024) {
      setError("รูปสลิปใหญ่เกิน 5MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setSlip(String(reader.result || ""));
    reader.onerror = () => setError("เปิดรูปไม่สำเร็จ กรุณาเลือกใหม่");
    reader.readAsDataURL(file);
  };

  const send = async () => {
    setSending(true);
    setError("");
    try {
      setView(await callApi({ action: "pay", token, image: slip }));
    } catch (e: any) {
      // เน็ตหลุดหลังส่งถึงแล้ว = อาจจ่ายสำเร็จไปแล้ว → ถามผลก่อนบอกว่าไม่ผ่าน
      const v = await refresh().catch(() => null);
      if (!v || v.state === "waiting") setError(e instanceof TypeError ? "อินเทอร์เน็ตมีปัญหา กรุณากดส่งอีกครั้ง" : e.message);
    } finally {
      setSending(false);
    }
  };

  const body = () => {
    if (loadError) {
      return (
        <div className="py-8 text-center space-y-3">
          <AlertTriangle className="w-10 h-10 mx-auto text-amber-600" />
          <p className="text-base leading-relaxed">{loadError}</p>
        </div>
      );
    }
    if (!view) return <Loader2 className="w-8 h-8 my-16 mx-auto animate-spin text-[var(--muted)]" />;
    if (view.state === "paid") {
      return (
        <div className="py-8 text-center space-y-3">
          <CheckCircle2 className="w-14 h-14 mx-auto text-emerald-600 dark:text-emerald-400" />
          <h1 className="text-xl font-bold">ชำระเงินสำเร็จ</h1>
          <p className="text-base">
            แพ็กเกจ {planName(view.plan)} ใช้ได้ถึง {thaiDate(view.paidUntil)}
          </p>
          <p className="text-sm text-[var(--muted)]">กลับไปที่หน้าจอคอมได้เลย ปิดหน้านี้ได้</p>
        </div>
      );
    }
    if (view.state === "stuck") {
      return (
        <div className="py-8 text-center space-y-3">
          <AlertTriangle className="w-10 h-10 mx-auto text-amber-600" />
          <h1 className="text-lg font-bold">รับสลิปแล้ว แต่ยังเปิดแพ็กเกจไม่สำเร็จ</h1>
          <p className="text-base leading-relaxed">ไม่ต้องโอนซ้ำ กรุณาติดต่อทีมงาน PAKDEE พร้อมสลิป</p>
        </div>
      );
    }
    if (sending || checking) {
      return (
        <div className="py-14 text-center space-y-3" role="status">
          <Loader2 className="w-10 h-10 mx-auto animate-spin text-emerald-600 dark:text-emerald-400" />
          <p className="text-base font-semibold">กำลังตรวจสลิป</p>
          <p className="text-sm text-[var(--muted)]">อย่าเพิ่งปิดหน้านี้</p>
        </div>
      );
    }
    return (
      <div className="space-y-5">
        <div className="text-center">
          <h1 className="text-xl font-bold">ส่งสลิปค่าแพ็กเกจ</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {planName(view.plan)} {view.period === "yearly" ? "รายปี" : "รายเดือน"}
          </p>
          <p className="mt-1 text-3xl font-bold text-emerald-600 dark:text-emerald-400">฿{view.amount.toLocaleString("th-TH")}</p>
        </div>
        <label className="flex min-h-44 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--border)] p-4 cursor-pointer focus-within:border-emerald-600">
          {slip ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={slip} alt="สลิปที่เลือก" className="max-h-72 rounded-lg" />
              <span className="text-sm underline underline-offset-4 text-[var(--muted)]">เปลี่ยนรูป</span>
            </>
          ) : (
            <>
              <ImageUp className="w-8 h-8 text-[var(--muted)]" />
              <span className="text-base font-semibold">เลือกรูปสลิป</span>
              <span className="text-sm text-[var(--muted)]">โอนครบยอดแล้ว เลือกรูปจากคลังภาพ</span>
            </>
          )}
          {/* ระบุ jpeg/png = iPhone แปลงรูป HEIC ให้เอง */}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => onPick(e.currentTarget)} />
        </label>
        {error && (
          <div role="alert" className="rounded-xl bg-rose-500/10 p-3 text-sm font-semibold leading-relaxed text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}
        <button
          type="button"
          onClick={send}
          disabled={!slip}
          className="w-full rounded-2xl bg-emerald-600 py-3.5 text-base font-bold text-white disabled:opacity-40 cursor-pointer"
        >
          ส่งสลิป
        </button>
      </div>
    );
  };

  return (
    <main className="min-h-dvh flex flex-col items-center justify-center bg-[var(--background)] p-4 text-[var(--foreground)]">
      <div className="mb-4 text-lg font-bold text-emerald-700 dark:text-emerald-300">PAKDEE</div>
      <div className="w-full max-w-sm rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5">{body()}</div>
    </main>
  );
}
