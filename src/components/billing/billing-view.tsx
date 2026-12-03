"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  FileSignature,
  Gauge,
  Loader2,
  Receipt,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Upload,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";
import { generatePromptPayQRCode } from "@/lib/promptpay";

/**
 * แพ็กเกจ & การชำระเงิน (เจ้าของหอเท่านั้น) — ซื้อ PRO / ELITE ต่อสาขา แบบเดือนต่อเดือน (รายปีเอาออกแล้ว 2026-12-03)
 * โอนพร้อมเพย์บริษัท → แนบสลิป → ตรวจอัตโนมัติ (Slip2Go) → อัปเกรดทันที (/api/billing)
 */

type Plan = "starter" | "pro" | "elite";
type Period = "monthly" | "yearly";

interface BranchRow {
  id: string;
  name: string;
  plan: Plan;
  period: string | null;
  expiresAt: string | null;
}
interface Status {
  ready: boolean;
  needsSql: boolean;
  promptpayNumber: string;
  promptpayName: string;
  prices: Record<"pro" | "elite", Record<Period, number>>;
  branches: BranchRow[];
  payments: any[];
}

const PLAN_INFO: Record<
  Plan,
  { name: string; headline: string; tagline: string; features: [React.ElementType, string][]; footnote: string }
> = {
  starter: {
    name: "Starter",
    headline: "เริ่มต้นใช้งาน",
    tagline: "ลองใช้ระบบจัดการหอพักฟรี",
    features: [
      [Building2, "1 ตึก / ไม่เกิน 30 ห้อง"],
      [Gauge, "จดมิเตอร์น้ำ-ไฟ"],
      [Receipt, "ออกบิล + ใบเสร็จ"],
      [Users, "ทะเบียนผู้เช่า + แจ้งซ่อม"],
      [UserX, "ไม่มีบัญชีลูกน้อง"],
    ],
    footnote: "ใช้ฟรีไม่มีวันหมดอายุ",
  },
  pro: {
    name: "Pro",
    headline: "ครบสำหรับหอพักมืออาชีพ",
    tagline: "ทำงานอัตโนมัติ ประหยัดเวลาทุกเดือน",
    features: [
      [CalendarDays, "ห้องรายวัน + ปฏิทินจอง"],
      [FileSignature, "เซ็นสัญญาเช่าออนไลน์"],
      [ScanLine, "ตรวจสลิปโอนเงินอัตโนมัติ"],
      [Bell, "แจ้งเตือนบิล / ค้างชำระทาง LINE"],
      [UserPlus, "ลูกน้องช่วยดูแลได้ สาขาละ 1 คน"],
      [Check, "ทุกอย่างใน Starter"],
    ],
    footnote: "คิดราคาต่อสาขา · หมดอายุแล้วกลับเป็น Starter (ข้อมูลไม่หาย)",
  },
  elite: {
    name: "Elite",
    headline: "สำหรับธุรกิจหลายสาขา",
    tagline: "ขยายได้ไม่จำกัด ทีมงานไม่จำกัด",
    features: [
      [Building2, "หลายสาขา / ไม่จำกัดห้อง"],
      [Users, "ลูกน้องไม่จำกัด"],
      [ShieldCheck, "แยกสิทธิ์ เจ้าของ / ลูกน้อง + บันทึกการใช้งาน"],
      [Check, "ทุกอย่างใน Pro"],
    ],
    footnote: "คิดราคาต่อสาขา · หมดอายุแล้วกลับเป็น Starter (ข้อมูลไม่หาย)",
  },
};

const thaiDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }) : "";
const baht = (n: number) => `฿${Number(n || 0).toLocaleString("th-TH")}`;

async function requestBilling(action: string, body: Record<string, unknown> = {}) {
  const user = JSON.parse(localStorage.getItem("pakdee_auth_session_v1") || "null");
  const password = localStorage.getItem("pakdee_user_password");
  if (!user?.id || !password) throw new Error("กรุณาเข้าสู่ระบบใหม่");
  const encoded = btoa(Array.from(new TextEncoder().encode(`${user.id}:${password}`), (b) => String.fromCharCode(b)).join(""));
  const res = await fetch("/api/billing", {
    method: "POST",
    headers: { Authorization: `Basic ${encoded}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...body }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "ดำเนินการไม่สำเร็จ");
  return data;
}

export function BillingView({ activePropertyId }: { activePropertyId?: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [period, setPeriod] = useState<Period>("monthly");
  const [checkout, setCheckout] = useState<{ plan: "pro" | "elite"; amount: number; qr: string } | null>(null);
  const [slip, setSlip] = useState<string>("");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");
  const [done, setDone] = useState<{ plan: string; expiresAt: string; branch: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const s = await requestBilling("status");
      setStatus(s);
      setBranchId(activePropertyId || "");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [activePropertyId]);

  useEffect(() => {
    void load();
  }, [load]);

  const branch = status?.branches.find((b) => b.id === branchId);

  const startCheckout = async (plan: "pro" | "elite") => {
    if (!status) return;
    const amount = status.prices[plan][period];
    const qr = await generatePromptPayQRCode(status.promptpayNumber, amount);
    setCheckout({ plan, amount, qr });
    setSlip("");
    setPayError("");
    setDone(null);
  };

  const onPickSlip = (file?: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setPayError("รูปสลิปใหญ่เกิน 5MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setSlip(String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  const pay = async () => {
    if (!checkout || !branch || !slip) return;
    setPaying(true);
    setPayError("");
    try {
      const r = await requestBilling("pay", { propertyId: branch.id, plan: checkout.plan, period, image: slip });
      setDone({ plan: r.plan, expiresAt: r.expiresAt, branch: r.branch });
      await load();
    } catch (e: any) {
      setPayError(e.message);
    } finally {
      setPaying(false);
    }
  };

  if (error) {
    return <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] text-sm text-rose-600">{error}</div>;
  }
  if (!status) {
    return (
      <div className="p-10 flex justify-center text-[var(--muted)]">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  const yearlySave = (p: "pro" | "elite") => {
    const m = status.prices[p].monthly * 12;
    const y = status.prices[p].yearly;
    return m > 0 && y > 0 && y < m ? Math.round(((m - y) / m) * 100) : 0;
  };
  const maxSave = Math.max(yearlySave("pro"), yearlySave("elite"));

  return (
    <div className="space-y-8">
      {/* หัวข้อ + เลือกรอบชำระ + เลือกสาขา (กลางหน้า) */}
      <div className="relative pt-4 pb-2 flex flex-col items-center text-center gap-5">
        <button
          onClick={load}
          title="รีเฟรช"
          className="absolute right-0 top-0 p-2 rounded-xl border border-[var(--border)] text-[var(--muted)] cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
        <h1 className="text-2xl md:text-3xl font-bold text-[var(--foreground)]">อัปเกรดแพ็กเกจของคุณ</h1>

        <div className="text-sm text-[var(--muted)]">จ่ายเดือนต่อเดือน · ไม่ผูกมัด · ไม่ต่ออายุอัตโนมัติ</div>

        {/* ซื้อให้สาขาที่เปิดอยู่เท่านั้น (เปลี่ยนสาขาที่ปุ่ม "เลือกสาขา" ด้านบนของแอป) */}
        {branch ? (
          <div className="text-sm text-[var(--muted)]">
            สำหรับสาขา <span className="font-semibold text-[var(--foreground)]">{branch.name}</span>
          </div>
        ) : (
          <div className="text-xs text-[var(--muted)]">ไม่พบสาขาที่เปิดอยู่ในบัญชีของคุณ</div>
        )}
      </div>

      {!status.ready && (
        <div className="max-w-5xl mx-auto p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-400 text-center">
          ระบบชำระเงินยังไม่พร้อม (ทีมงานยังตั้งค่าไม่ครบ) — ดูราคาได้ แต่ยังชำระเงินไม่ได้ กรุณาติดต่อทีมงาน PAKDEE
        </div>
      )}

      {/* การ์ดแพ็กเกจ */}
      <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-5">
        {(["starter", "pro", "elite"] as Plan[]).map((p) => {
          const info = PLAN_INFO[p];
          const current = branch?.plan === p;
          const paid = p !== "starter";
          const price = paid ? status.prices[p][period] : 0;
          const recommended = p === "pro";
          return (
            <div
              key={p}
              className={`rounded-3xl border p-6 flex flex-col ${
                recommended
                  ? "border-emerald-500/60 bg-gradient-to-b from-emerald-500/10 to-teal-500/5 shadow-lg shadow-emerald-500/10"
                  : "border-[var(--border)] bg-[var(--card)]"
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="text-base font-bold text-[var(--foreground)]">{info.name}</div>
                {recommended && (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold tracking-wide">
                    แนะนำ
                  </span>
                )}
              </div>
              <div className="mt-5 text-2xl font-bold text-[var(--foreground)] leading-tight">{info.headline}</div>
              <div className="mt-1 text-sm text-[var(--muted)]">{info.tagline}</div>

              {/* ปุ่ม */}
              <div className="mt-5">
                {current ? (
                  paid && price > 0 && status.ready ? (
                    <button
                      onClick={() => startCheckout(p as "pro" | "elite")}
                      className="w-full py-2.5 rounded-full border border-[var(--border)] text-sm font-semibold text-[var(--foreground)] hover:bg-[var(--subtle)] cursor-pointer"
                    >
                      แพ็กเกจปัจจุบัน · ต่ออายุอีก 1 เดือน
                    </button>
                  ) : (
                    <div className="w-full py-2.5 rounded-full border border-[var(--border)] text-center text-sm text-[var(--muted)]">
                      แพ็กเกจปัจจุบัน
                    </div>
                  )
                ) : !paid ? (
                  <div className="w-full py-2.5 rounded-full border border-[var(--border)] text-center text-sm text-[var(--muted)]">
                    ใช้ฟรี
                  </div>
                ) : (
                  <button
                    disabled={!status.ready || !(price > 0) || !branch}
                    onClick={() => startCheckout(p as "pro" | "elite")}
                    className={`w-full py-2.5 rounded-full text-sm font-bold transition cursor-pointer disabled:opacity-40 inline-flex items-center justify-center gap-1.5 ${
                      recommended
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : "bg-[var(--foreground)] text-[var(--background)] hover:opacity-90"
                    }`}
                  >
                    <Sparkles className="w-4 h-4" /> อัปเกรดเป็น {info.name}
                  </button>
                )}
                <div className="mt-2 text-center text-[11px] text-[var(--muted)] min-h-[16px]">
                  {current && paid
                    ? branch?.expiresAt
                      ? `ใช้ได้ถึง ${thaiDate(branch.expiresAt)}`
                      : "ไม่มีวันหมดอายุ"
                    : paid
                    ? "จ่ายผ่านพร้อมเพย์ · ไม่ต่ออายุอัตโนมัติ"
                    : ""}
                </div>
              </div>

              {/* ราคา */}
              <div className="mt-4 flex items-baseline gap-1 text-[var(--foreground)]">
                {paid && !(price > 0) ? (
                  <span className="text-sm text-[var(--muted)]">ยังไม่เปิดขาย</span>
                ) : (
                  <>
                    <span className="text-sm align-top">฿</span>
                    <span className="text-3xl font-semibold">{Number(price).toLocaleString("th-TH")}</span>
                    <span className="text-sm text-[var(--muted)]">/ {period === "monthly" ? "เดือน" : "ปี"} / สาขา</span>
                  </>
                )}
              </div>

              {/* ฟีเจอร์ */}
              <ul className="mt-5 space-y-3 text-sm flex-1">
                {info.features.map(([Icon, text]) => (
                  <li key={text} className="flex items-start gap-3 text-[var(--foreground)]">
                    <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${recommended ? "text-emerald-600" : "text-[var(--muted)]"}`} />
                    {text}
                  </li>
                ))}
              </ul>
              <div className="mt-6 text-[11px] text-[var(--muted)]">{info.footnote}</div>
            </div>
          );
        })}
      </div>

      {/* History */}
      <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] text-sm font-bold">ประวัติการชำระค่าแพ็กเกจ</div>
        <table className="w-full text-xs">
          <thead className="bg-[var(--subtle)] text-[11px] text-[var(--muted)]">
            <tr>
              <th className="px-4 py-2.5 text-left font-semibold">วันที่</th>
              <th className="px-4 py-2.5 text-left font-semibold">สาขา</th>
              <th className="px-4 py-2.5 text-left font-semibold">แพ็กเกจ</th>
              <th className="px-4 py-2.5 text-right font-semibold">ยอด</th>
              <th className="px-4 py-2.5 text-left font-semibold">ผล</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {status.payments.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-[var(--muted)]">
                  ยังไม่มีการชำระ
                </td>
              </tr>
            ) : (
              status.payments.map((p, i) => (
                <tr key={i}>
                  <td className="px-4 py-2.5 whitespace-nowrap">{thaiDate(p.created_at)}</td>
                  <td className="px-4 py-2.5">{p.branch_name}</td>
                  <td className="px-4 py-2.5">
                    {String(p.plan).toUpperCase()} · {p.period === "yearly" ? "รายปี" : "รายเดือน"}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono">{baht(p.amount)}</td>
                  <td className="px-4 py-2.5">
                    {p.status === "passed" ? (
                      <span className="text-emerald-600 font-semibold">สำเร็จ · ใช้ได้ถึง {thaiDate(p.expires_at)}</span>
                    ) : (
                      <span className="text-rose-600" title={p.error || ""}>
                        ไม่ผ่าน{p.error ? `: ${p.error}` : ""}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Checkout */}
      {checkout && branch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="bg-[var(--card)] w-full max-w-md rounded-2xl border border-[var(--border)] shadow-2xl p-6 space-y-4 text-xs max-h-[95vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h4 className="text-sm font-bold">
                {done ? "ชำระเงินสำเร็จ" : `อัปเกรด ${branch.name} → ${PLAN_INFO[checkout.plan].name}`}
              </h4>
              <button onClick={() => setCheckout(null)} disabled={paying} className="p-1 rounded-lg text-[var(--muted)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {done ? (
              <div className="text-center space-y-3 py-4">
                <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
                <div className="text-sm font-bold">
                  สาขา {done.branch} เป็น {String(done.plan).toUpperCase()} แล้ว
                </div>
                <div className="text-[var(--muted)]">ใช้งานได้ถึง {thaiDate(done.expiresAt)}</div>
                <button onClick={() => setCheckout(null)} className="px-6 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">
                  เสร็จสิ้น
                </button>
              </div>
            ) : (
              <>
                <div className="text-center space-y-1">
                  <div className="text-[var(--muted)]">
                    {PLAN_INFO[checkout.plan].name} · {period === "monthly" ? "รายเดือน" : "รายปี"} · สาขา {branch.name}
                  </div>
                  <div className="text-3xl font-black text-emerald-600">{baht(checkout.amount)}</div>
                </div>
                <div className="flex flex-col items-center gap-1 p-3 rounded-xl bg-white border border-[var(--border)]">
                  {checkout.qr && <img src={checkout.qr} alt="PromptPay QR" className="w-52 h-52" />}
                  <div className="text-slate-700 font-semibold">{status.promptpayName || "PAKDEE"}</div>
                  <div className="text-slate-500 font-mono">พร้อมเพย์ {status.promptpayNumber}</div>
                </div>
                <ol className="list-decimal pl-5 space-y-0.5 text-[var(--muted)]">
                  <li>สแกน QR ด้วยแอปธนาคาร โอนยอด {baht(checkout.amount)} พอดี</li>
                  <li>แนบรูปสลิปด้านล่าง แล้วกด "ยืนยันการชำระ"</li>
                  <li>ระบบตรวจสลิปอัตโนมัติ ผ่านแล้วอัปเกรดทันที</li>
                </ol>
                {branch.plan !== "starter" && branch.plan !== checkout.plan && (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700">
                    เปลี่ยนจาก {branch.plan.toUpperCase()} → {checkout.plan.toUpperCase()}: เริ่มนับวันใหม่จากวันนี้ (ไม่คืนเงินส่วนที่เหลือของแพ็กเกจเดิม)
                  </div>
                )}
                <label className="flex flex-col items-center justify-center gap-1 p-4 rounded-xl border-2 border-dashed border-[var(--border)] cursor-pointer hover:bg-[var(--subtle)]">
                  {slip ? (
                    <img src={slip} alt="สลิป" className="max-h-48 rounded-lg" />
                  ) : (
                    <>
                      <Upload className="w-5 h-5 text-[var(--muted)]" />
                      <span className="font-semibold">แนบรูปสลิป</span>
                      <span className="text-[10px] text-[var(--muted)]">JPG / PNG ไม่เกิน 5MB</span>
                    </>
                  )}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => onPickSlip(e.target.files?.[0])} />
                </label>
                {payError && <div className="p-2.5 rounded-xl bg-rose-500/10 text-rose-600 font-semibold">{payError}</div>}
                <button
                  onClick={pay}
                  disabled={!slip || paying}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-40 cursor-pointer"
                >
                  {paying ? "กำลังตรวจสลิป..." : "ยืนยันการชำระ"}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
