"use client";

import { requestBilling } from "@/lib/billing-client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  MessageCircle,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Download,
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
import { QrPayment, SlipLink, type QrCharge } from "@/components/billing/qr-payment";
import { PhoneSlip } from "@/components/billing/phone-slip";
import { PlanSkyline } from "@/components/billing/plan-skyline";

/**
 * แพ็กเกจ & การชำระเงิน (เจ้าของหอเท่านั้น) — ซื้อ PRO / ELITE ต่อสาขา รายเดือน / รายปี
 * ทางหลัก: สแกน QR → ระบบตรวจเงินเข้าเอง (Beam — qr-payment.tsx) · ทางสำรอง / ยังไม่ได้ตั้ง Beam:
 * โอนพร้อมเพย์บริษัท → ส่งสลิปจากมือถือ (phone-slip.tsx) หรือแนบในเครื่อง → ตรวจอัตโนมัติ (Slip2Go) → อัปเกรดทันที (/api/billing)
 */

type Plan = "starter" | "pro" | "elite";
type Period = "monthly" | "yearly";

interface BranchRow {
  id: string;
  name: string;
  plan: Plan;
  period: string | null;
  expiresAt: string | null;
  /** หมดอายุ / หมดทดลอง / ยังไม่ชำระ = ล็อก */
  locked?: boolean;
  /** อยู่ในช่วงทดลองฟรี 30 วัน */
  trial?: boolean;
  /** หมดอายุแล้วแต่ยังใช้ได้ (ผ่อนผัน 7 วัน) → วันที่จะล็อก */
  graceUntil?: string | null;
  /** แพ็กเกจต่อบัญชี: จำนวนสาขาที่มี / สร้างได้ (null = ไม่จำกัด) */
  branchCount?: number;
  branchLimit?: number | null;
}
interface Status {
  /** แนบสลิปได้ */
  ready: boolean;
  /** จ่ายด้วย QR ที่ตรวจเงินเข้าเองได้ · test = ไม่ใช่เงินจริง */
  gateway?: { ready: boolean; test: "mock" | "playground" | null; needsSql?: boolean };
  needsSql: boolean;
  promptpayNumber: string;
  promptpayName: string;
  prices: Record<Plan, Record<Period, number>>;
  branches: BranchRow[];
  /** แพ็กเกจของบัญชี (ใช้ทุกสาขา — 2026-12-04) */
  account?: Omit<BranchRow, "id" | "name">;
  payments: any[];
  line?: { ready: boolean; addFriendUrl: string; linked: boolean; displayName: string; linkedAt: string | null };
}

const PLAN_INFO: Record<
  Plan,
  { name: string; emoji: string; headline: string; tagline: string; features: [React.ElementType, string][]; footnote: string }
> = {
  starter: {
    name: "Starter",
    emoji: "🌱",
    headline: "เริ่มต้นใช้งาน",
    tagline: "ครบงานพื้นฐาน",
    features: [
      [Building2, "1 สาขา / ไม่เกิน 30 ห้อง"],
      [Gauge, "จดมิเตอร์น้ำ-ไฟ"],
      [Receipt, "ออกบิล + ใบเสร็จ"],
      [Users, "ทะเบียนผู้เช่า + แจ้งซ่อม"],
      [UserX, "ไม่มีบัญชีผู้ดูแล"],
    ],
    footnote: "บัญชีใหม่ทดลองฟรี 30 วัน · คิดราคาต่อบัญชี · หมดอายุแล้วระบบล็อกจนกว่าจะต่ออายุ (ข้อมูลไม่หาย)",
  },
  pro: {
    name: "Pro",
    emoji: "🚀",
    headline: "ครบสำหรับหอพักมืออาชีพ",
    tagline: "ทำงานอัตโนมัติ ประหยัดเวลาทุกเดือน",
    features: [
      [Building2, "สูงสุด 3 สาขา / ไม่จำกัดห้อง"],
      [CalendarDays, "ห้องรายวัน + ปฏิทินจอง"],
      [FileSignature, "เซ็นสัญญาเช่าออนไลน์"],
      [ScanLine, "ตรวจสลิปโอนเงินอัตโนมัติ"],
      [Bell, "แจ้งเตือนบิล / ค้างชำระทาง LINE"],
      [UserPlus, "ผู้ดูแลช่วยดูแลได้ สาขาละ 1 คน"],
      [Check, "ทุกอย่างใน Starter"],
    ],
    footnote: "คิดราคาต่อบัญชี (ใช้ได้ทุกสาขาในบัญชี) · หมดอายุแล้วระบบล็อกจนกว่าจะต่ออายุ (ข้อมูลไม่หาย)",
  },
  elite: {
    name: "Elite",
    emoji: "👑",
    headline: "สำหรับธุรกิจหลายสาขา",
    tagline: "ขยายได้ไม่จำกัด ทีมงานไม่จำกัด",
    features: [
      [Building2, "สาขาไม่จำกัด / ไม่จำกัดห้อง"],
      [Users, "ผู้ดูแลไม่จำกัด"],
      [ShieldCheck, "แยกสิทธิ์ เจ้าของ / ผู้ดูแล + บันทึกการใช้งาน"],
      [Check, "ทุกอย่างใน Pro"],
    ],
    footnote: "คิดราคาต่อบัญชี (ใช้ได้ทุกสาขาในบัญชี) · หมดอายุแล้วระบบล็อกจนกว่าจะต่ออายุ (ข้อมูลไม่หาย)",
  },
};

const BRANCH_LIMIT: Record<Plan, number | null> = { starter: 1, pro: 3, elite: null };

const thaiDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }) : "";
const baht = (n: number) => `฿${Number(n || 0).toLocaleString("th-TH")}`;

export function BillingView({
  activePropertyId,
  onPlanChanged,
}: {
  activePropertyId?: string;
  /** เรียกหลังชำระสำเร็จ — ให้หน้าหลักโหลดจำนวนสาขาที่สร้างได้ใหม่ (หน้าเลือกสาขา) */
  onPlanChanged?: () => void | Promise<unknown>;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [period, setPeriod] = useState<Period>("monthly");
  const [method, setMethod] = useState<"qr" | "slip">("slip");
  const [charge, setCharge] = useState<QrCharge | null>(null);
  const [chargeError, setChargeError] = useState("");
  const chargeSeq = useRef(0);
  const [checkout, setCheckout] = useState<{ plan: Plan; amount: number; qr: string } | null>(null);
  const [slip, setSlip] = useState<string>("");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");
  const [done, setDone] = useState<{ plan: string; expiresAt: string; branch: string } | null>(null);
  const [lineCode, setLineCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [lineError, setLineError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const s = await requestBilling("status");
      setStatus(s);
      if (s.line?.linked) setLineCode(null);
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

  // มือถือ: การ์ดแพ็กเกจปัดข้าง (ผู้ใช้ขอ 2026-12-24) — activeCard = ใบที่อยู่กลางจอ · เปิดมาเริ่มที่แพ็กเกจที่ใช้อยู่
  const cardsRef = useRef<HTMLDivElement>(null);
  const didCenterRef = useRef(false);
  const [activeCard, setActiveCard] = useState(0);
  const centerCard = useCallback((i: number, behavior: ScrollBehavior) => {
    const box = cardsRef.current;
    const card = box?.children[i] as HTMLElement | undefined;
    if (!box || !card || box.scrollWidth <= box.clientWidth + 1) return;
    const b = box.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    box.scrollTo({ left: box.scrollLeft + c.left + c.width / 2 - (b.left + b.width / 2), behavior });
  }, []);
  const onCardsScroll = () => {
    const box = cardsRef.current;
    if (!box) return;
    const b = box.getBoundingClientRect();
    const dist = Array.from(box.children).map((el) => {
      const c = el.getBoundingClientRect();
      return Math.abs(c.left + c.width / 2 - (b.left + b.width / 2));
    });
    setActiveCard(dist.indexOf(Math.min(...dist)));
  };
  const accountPlan = status?.account?.plan;
  useEffect(() => {
    if (!accountPlan || didCenterRef.current) return;
    didCenterRef.current = true;
    centerCard(["starter", "pro", "elite"].indexOf(accountPlan), "auto");
  }, [accountPlan, centerCard]);

  // แพ็กเกจต่อบัญชี (2026-12-04): ซื้อ/ต่ออายุครั้งเดียวใช้ทุกสาขา
  void branchId;
  const branch: BranchRow | undefined = status?.account ? { id: "*", name: "บัญชีของคุณ", ...status.account } : undefined;
  const branchCount = status?.account?.branchCount ?? status?.branches.length ?? 0;

  // แนบสลิปหรือ QR อย่างใดอย่างหนึ่งพร้อม = ซื้อได้
  const canPay = Boolean(status?.ready || status?.gateway?.ready);

  const newCharge = async (plan: Plan) => {
    const seq = ++chargeSeq.current;
    setCharge(null);
    setChargeError("");
    try {
      const c = await requestBilling("charge", { plan, period });
      // ปิดหน้าต่าง / เลือกแพ็กเกจอื่นไปแล้ว = ไม่ใช้ QR ใบนี้
      if (seq === chargeSeq.current) setCharge(c);
    } catch (e: any) {
      if (seq === chargeSeq.current) setChargeError(e.message);
    }
  };

  const closeCheckout = () => {
    chargeSeq.current++;
    setCheckout(null);
    setCharge(null);
  };

  const onQrPaid = (r: { plan: string; expiresAt: string }) => {
    setDone({ ...r, branch: "" });
    void load();
    void onPlanChanged?.();
  };

  const startCheckout = async (plan: Plan) => {
    if (!status) return;
    const amount = status.prices[plan][period];
    const useQr = Boolean(status.gateway?.ready);
    setMethod(useQr ? "qr" : "slip");
    if (useQr) void newCharge(plan);
    const qr = status.ready ? await generatePromptPayQRCode(status.promptpayNumber, amount) : "";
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
      const r = await requestBilling("pay", { plan: checkout.plan, period, image: slip });
      setDone({ plan: r.plan, expiresAt: r.expiresAt, branch: r.branch });
      await load();
      void onPlanChanged?.();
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

  const yearlySave = (p: Plan) => {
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

        <div className="relative grid grid-cols-2 p-1 rounded-full bg-[var(--subtle)] border border-[var(--border)]">
          {/* แถบขาวเลื่อนตามรอบที่เลือก */}
          <span
            aria-hidden="true"
            className={`absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-[var(--card)] shadow-sm transition-transform duration-300 ease-out motion-reduce:transition-none ${period === "yearly" ? "translate-x-full" : ""}`}
          />
          {(["monthly", "yearly"] as Period[]).map((p) => (
            <button
              key={p}
              onClick={() => {
                setPeriod(p);
                setCheckout(null);
              }}
              aria-pressed={period === p}
              className={`relative px-6 py-2.5 rounded-full text-base font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                period === p ? "text-[var(--foreground)]" : "text-[var(--muted)]"
              }`}
            >
              {p === "monthly" ? "รายเดือน" : "รายปี"}
              {p === "yearly" && maxSave > 0 && (
                <span className="ml-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">ประหยัด {maxSave}%</span>
              )}
            </button>
          ))}
        </div>
        {!branch && <div className="text-xs text-[var(--muted)]">ไม่พบข้อมูลแพ็กเกจของบัญชี</div>}
      </div>

      {!canPay && (
        <div className="max-w-5xl mx-auto p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-400 text-center">
          ระบบชำระเงินยังไม่พร้อม (ทีมงานยังตั้งค่าไม่ครบ) — ดูราคาได้ แต่ยังชำระเงินไม่ได้ กรุณาติดต่อทีมงาน PAKDEE
        </div>
      )}

      {/* การ์ดแพ็กเกจ */}
      <div>
      {/* < 768px: แถวเดียวปัดข้าง หยุดทีละใบ เห็นขอบใบถัดไป · กว้างกว่านั้น: ตาราง */}
      <div
        ref={cardsRef}
        onScroll={onCardsScroll}
        className="-mx-3 px-3 pt-2 pb-5 flex gap-3 overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden
          md:max-w-6xl md:mx-auto md:p-0 md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-5 md:overflow-visible"
      >
        {(["starter", "pro", "elite"] as Plan[]).map((p, cardIdx) => {
          const info = PLAN_INFO[p];
          // รอบที่สาขาใช้อยู่จริง (ซื้อรายปี = yearly · รายเดือน / dev ตั้งให้ / ของเดิม = monthly)
          const branchPeriod: Period = branch?.period === "yearly" ? "yearly" : "monthly";
          const samePlan = branch?.plan === p;
          // "แพ็กเกจปัจจุบัน" = แพ็กเกจเดียวกัน + รอบเดียวกับที่ดูอยู่ (Starter ไม่มีรอบ)
          const current = samePlan && branchPeriod === period;
          // แพ็กเกจเดียวกันแต่ดูอีกรอบ → ปุ่ม "เปลี่ยนเป็นรายปี/รายเดือน"
          const switchPeriod = samePlan && !current;
          const paid = true; // ทุกแพ็กเกจต้องจ่าย (Starter มีทดลองฟรีครั้งแรก)
          const price = status.prices[p][period];
          // การ์ดสีเขียว = แพ็กเกจที่ใช้อยู่ในรอบที่ดูเท่านั้น · ไม่มี = ไม่มีการ์ดไหนเขียว (ผู้ใช้ขอ 2026-12-24)
          const highlighted = current;
          return (
            <div
              key={p}
              // จอใหญ่: 3 การ์ดใช้แถวร่วมกัน (subgrid) ราคา/ปุ่ม/รายการจึงตรงแนวกันเสมอ · ชี้การ์ด = ลอยขึ้น + ไฟในตึกติดทีละห้อง
              data-active={cardIdx === activeCard}
              className={`group w-[86%] shrink-0 snap-center md:w-auto rounded-[2rem] border overflow-hidden flex flex-col lg:grid lg:grid-rows-subgrid lg:row-span-7 lg:gap-y-0 bg-[var(--card)] transition-[translate,box-shadow,border-color] duration-300 ease-out
                hover:-translate-y-2 hover:shadow-2xl motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${
                highlighted
                  ? "border-emerald-600 ring-1 ring-emerald-600 shadow-xl shadow-emerald-600/15 hover:shadow-emerald-600/25"
                  : "border-[var(--border)] hover:border-[var(--muted)] hover:shadow-black/10"
              }`}
            >
              <div
                className={`px-5 pt-3 border-b transition-colors duration-500 ${
                  highlighted
                    ? "bg-emerald-600 border-emerald-600 text-emerald-200"
                    : "bg-[var(--subtle)] border-[var(--border)] text-[var(--muted)] group-hover:text-[var(--foreground)]"
                }`}
              >
                <PlanSkyline plan={p} lit={highlighted} />
              </div>
              <div className="px-6 pt-4 flex items-center justify-between gap-2">
                <div className="text-lg font-bold text-[var(--foreground)]">
                  {info.name} <span aria-hidden="true">{info.emoji}</span>
                </div>
                {samePlan && branch?.locked ? (
                  <span className="px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 text-xs font-bold">
                    {branch?.period === "unpaid" ? "ยังไม่ชำระ" : branch?.period === "trial" ? "หมดทดลองฟรี" : "หมดอายุ"}
                  </span>
                ) : samePlan && branch?.trial ? (
                  <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs font-bold">
                    ทดลองฟรี
                  </span>
                ) : current && paid ? (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                    ใช้อยู่ · {branchPeriod === "yearly" ? "รายปี" : "รายเดือน"}
                  </span>
                ) : switchPeriod && paid ? (
                  <span className="px-2.5 py-1 rounded-full bg-[var(--subtle)] text-[var(--muted)] text-xs font-bold">
                    ใช้อยู่แบบ{branchPeriod === "yearly" ? "รายปี" : "รายเดือน"}
                  </span>
                ) : p === "pro" ? (
                  <span className="px-2.5 py-1 rounded-full bg-[var(--subtle)] text-[var(--muted)] text-xs font-bold">
                    แนะนำ
                  </span>
                ) : null}
              </div>
              <div className="px-6 pt-2">
                <div className="text-2xl font-bold text-[var(--foreground)] leading-snug text-balance" style={{ fontFamily: "var(--font-serif-th)" }}>{info.headline}</div>
                <div className="mt-0.5 text-sm text-[var(--muted)]">{info.tagline}</div>
              </div>

              {/* ราคา — สลับรอบแล้วตัวเลขเลื่อนเข้าใหม่ (key) */}
              <div className="px-6 pt-4">
                {!(price > 0) ? (
                  <span className="text-base text-[var(--muted)]">ยังไม่เปิดขาย</span>
                ) : (
                  <div key={period} className="plan-price-in">
                    <div className="flex items-baseline gap-1.5 text-[var(--foreground)]">
                      <span className="text-xl font-semibold">฿</span>
                      <span className="text-4xl font-bold tracking-tight tabular-nums">{Number(price).toLocaleString("th-TH")}</span>
                      <span className="text-sm text-[var(--muted)]">/ {period === "monthly" ? "เดือน" : "ปี"} / บัญชี</span>
                    </div>
                    {period === "yearly" && yearlySave(p) > 0 && (
                      <div className="mt-1 text-xs text-emerald-600 dark:text-emerald-400 font-semibold">ประหยัด {yearlySave(p)}% เทียบจ่ายรายเดือน</div>
                    )}
                  </div>
                )}
              </div>

              {/* ปุ่ม */}
              <div className="px-6 pt-4">
                {current && !branch?.trial && !branch?.locked ? (
                  paid && price > 0 && canPay ? (
                    <button
                      onClick={() => startCheckout(p as Plan)}
                      className="w-full py-3 rounded-full border border-[var(--border)] text-base font-semibold text-[var(--foreground)] bg-[var(--card)] hover:bg-[var(--subtle)] cursor-pointer"
                    >
                      แพ็กเกจปัจจุบัน · ต่ออายุอีก {period === "monthly" ? "1 เดือน" : "1 ปี"}
                    </button>
                  ) : (
                    <div className="w-full py-3 rounded-full border border-[var(--border)] text-center text-sm text-[var(--muted)]">
                      แพ็กเกจปัจจุบัน
                    </div>
                  )
                ) : (
                  <button
                    disabled={!canPay || !(price > 0) || !branch || (BRANCH_LIMIT[p] !== null && branchCount > (BRANCH_LIMIT[p] as number))}
                    title={BRANCH_LIMIT[p] !== null && branchCount > (BRANCH_LIMIT[p] as number) ? `บัญชีมี ${branchCount} สาขา เกินที่แพ็กเกจนี้รองรับ` : undefined}
                    onClick={() => startCheckout(p as Plan)}
                    className={`w-full py-3 rounded-full text-base font-bold transition cursor-pointer disabled:opacity-40 inline-flex items-center justify-center gap-1.5 ${
                      highlighted
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : "bg-[var(--foreground)] text-[var(--background)] hover:opacity-90"
                    }`}
                  >
                    <Sparkles className="w-4 h-4 transition-transform duration-500 group-hover:rotate-12 group-hover:scale-125" />{" "}
                    {samePlan && (branch?.trial || branch?.locked)
                      ? `ซื้อ ${info.name} ${period === "yearly" ? "รายปี" : "รายเดือน"}`
                      : switchPeriod
                      ? `เปลี่ยนเป็น ${info.name} ${period === "yearly" ? "รายปี" : "รายเดือน"}`
                      : `อัปเกรดเป็น ${info.name}`}
                  </button>
                )}
                <div className="mt-2 text-center text-xs text-[var(--muted)] min-h-[16px]">
                  {samePlan && branch?.trial && branch?.expiresAt
                    ? `ทดลองฟรีถึง ${thaiDate(branch.expiresAt)} · ซื้อตอนนี้ วันทดลองที่เหลือไม่หาย`
                    : samePlan && branch?.locked
                    ? `${branch?.period === "unpaid" ? "ยังไม่ได้ชำระ" : `หมดอายุ ${branch?.expiresAt ? thaiDate(branch.expiresAt) : ""}`} — ชำระเพื่อปลดล็อก`
                    : switchPeriod && paid
                    ? `ตอนนี้ใช้แบบ${branchPeriod === "yearly" ? "รายปี" : "รายเดือน"}${branch?.expiresAt ? ` ถึง ${thaiDate(branch.expiresAt)}` : ""}`
                    : current && paid
                    ? branch?.graceUntil
                      ? `หมดอายุ ${thaiDate(branch.expiresAt)} — ใช้ต่อได้ถึง ${thaiDate(branch.graceUntil)}`
                      : branch?.expiresAt
                      ? `ใช้ได้ถึง ${thaiDate(branch.expiresAt)}`
                      : "ไม่มีวันหมดอายุ"
                    : ""}
                </div>
              </div>

              {/* ฟีเจอร์ */}
              <ul className="px-6 pt-3 space-y-2.5 text-sm flex-1">
                {info.features.map(([Icon, text]) => (
                  <li key={text} className="flex items-start gap-3 text-[var(--foreground)]">
                    <Icon className={`w-[18px] h-[18px] shrink-0 mt-px ${highlighted ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--muted)]"}`} />
                    {text}
                  </li>
                ))}
              </ul>
              <div className="px-6 pt-4 pb-5 text-[11px] leading-relaxed text-[var(--muted)]">
                {info.footnote.replace("หมดอายุแล้วระบบล็อก", `${period === "yearly" ? "หมดอายุสิ้นเดือน" : "หมดอายุแล้ว"} ใช้ต่อได้อีก 7 วันแล้วระบบล็อก`)}
              </div>
            </div>
          );
        })}
      </div>
      {/* จุดบอกตำแหน่ง (มือถือ) — กดเลื่อนไปใบนั้นได้ */}
      <div className="md:hidden flex justify-center">
        {(["starter", "pro", "elite"] as Plan[]).map((p, i) => (
          <button
            key={p}
            type="button"
            onClick={() => centerCard(i, "smooth")}
            aria-label={`ดูแพ็กเกจ ${PLAN_INFO[p].name}`}
            aria-current={i === activeCard}
            className="p-3 cursor-pointer"
          >
            <span className={`block h-2 rounded-full transition-all duration-300 motion-reduce:transition-none ${i === activeCard ? "w-6 bg-emerald-600" : "w-2 bg-[var(--muted)]/40"}`} />
          </button>
        ))}
      </div>
      </div>

      {/* เตือนต่ออายุทาง LINE + ส่งสลิปในแชต (LINE OA ของ PAKDEE) */}
      {status.line?.ready && (
        <div className="max-w-5xl mx-auto rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 flex flex-col md:flex-row gap-5 md:items-center">
          <div className="w-12 h-12 rounded-2xl bg-[#06C755]/15 text-[#06C755] flex items-center justify-center shrink-0">
            <MessageCircle className="w-6 h-6" />
          </div>
          <div className="flex-1 space-y-1">
            <div className="text-base font-bold text-[var(--foreground)]">ต่ออายุอัตโนมัติผ่าน LINE</div>
            <div className="text-sm text-[var(--muted)]">
              ระบบส่ง LINE เตือนก่อนแพ็กเกจหมด 7 / 3 / 1 วัน พร้อม QR ยอดที่ต้องจ่าย — โอนแล้ว
              <b className="text-[var(--foreground)]"> ส่งรูปสลิปกลับในแชต ระบบต่ออายุให้ทันที</b> ไม่ต้องเข้าเว็บ
            </div>
            {status.line.linked ? (
              <div className="text-sm text-emerald-600 font-semibold">
                ✅ ผูก LINE แล้ว{status.line.displayName ? ` (${status.line.displayName})` : ""}
              </div>
            ) : lineCode ? (
              <div className="pt-2 space-y-1">
                <div className="text-sm">
                  {status.line.addFriendUrl ? (
                    <>
                      1) เพิ่มเพื่อน{" "}
                      <a href={status.line.addFriendUrl} target="_blank" rel="noreferrer" className="text-[#06C755] font-bold underline">
                        LINE ของ PAKDEE
                      </a>{" "}
                      &nbsp;2) ส่งรหัสนี้ในแชต:
                    </>
                  ) : (
                    "ส่งรหัสนี้ในแชต LINE ของ PAKDEE:"
                  )}
                </div>
                <div className="text-3xl font-black tracking-[0.3em] font-mono text-[var(--foreground)]">{lineCode.code}</div>
                <div className="text-[11px] text-[var(--muted)]">
                  ใช้ได้ถึง {new Date(lineCode.expiresAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" })} น. · ส่งแล้วกด "รีเฟรช" ด้านบน
                </div>
              </div>
            ) : null}
            {lineError && <div className="text-xs text-rose-600">{lineError}</div>}
          </div>
          <div className="shrink-0">
            {status.line.linked ? (
              <button
                onClick={async () => {
                  if (!window.confirm("ยกเลิกการผูก LINE? (จะไม่ได้รับแจ้งเตือนต่ออายุ)")) return;
                  try {
                    await requestBilling("lineUnlink");
                    await load();
                  } catch (e: any) {
                    setLineError(e.message);
                  }
                }}
                className="px-4 py-2 rounded-full border border-[var(--border)] text-sm text-[var(--muted)] cursor-pointer"
              >
                ยกเลิกการผูก
              </button>
            ) : (
              <button
                onClick={async () => {
                  setLineError("");
                  try {
                    const r = await requestBilling("lineCode");
                    setLineCode({ code: r.code, expiresAt: r.expiresAt });
                  } catch (e: any) {
                    setLineError(e.message);
                  }
                }}
                className="px-5 py-2.5 rounded-full bg-[#06C755] hover:bg-[#05b34c] text-white text-sm font-bold cursor-pointer"
              >
                {lineCode ? "ขอรหัสใหม่" : "รับรหัสผูก LINE"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* History */}
      <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] text-sm font-bold">ประวัติการชำระค่าแพ็กเกจ</div>
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-xs [&_th]:whitespace-nowrap">
          <thead className="bg-[var(--subtle)] text-[11px] text-[var(--muted)]">
            <tr>
              <th className="px-4 py-2.5 text-left font-semibold">วันที่</th>
              <th className="px-4 py-2.5 text-left font-semibold">บัญชี / สาขา</th>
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
        </table></div>
      </div>

      {/* Checkout */}
      {checkout && branch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className={`bg-[var(--card)] w-full max-w-md ${!done && method === "slip" ? "md:max-w-2xl" : ""} rounded-2xl border border-[var(--border)] shadow-2xl p-6 space-y-4 text-xs max-h-[95vh] overflow-y-auto`}>
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h4 className="text-sm font-bold">
                {done ? "ชำระเงินสำเร็จ" : `อัปเกรดบัญชี → ${PLAN_INFO[checkout.plan].name}`}
              </h4>
              <button onClick={closeCheckout} disabled={paying} aria-label="ปิด" className="p-1 rounded-lg text-[var(--muted)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {done ? (
              <div className="text-center space-y-3 py-4">
                <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
                <div className="text-sm font-bold">
                  บัญชีของคุณเป็น {String(done.plan).toUpperCase()} แล้ว (ทุกสาขา)
                </div>
                <div className="text-[var(--muted)]">ใช้งานได้ถึง {thaiDate(done.expiresAt)}</div>
                <button onClick={closeCheckout} className="px-6 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">
                  เสร็จสิ้น
                </button>
              </div>
            ) : (
              <>
                <div className="text-center space-y-1">
                  <div className="text-[var(--muted)]">
                    {PLAN_INFO[checkout.plan].name} · {period === "monthly" ? "รายเดือน" : "รายปี"} · ทั้งบัญชี ({branchCount} สาขา)
                  </div>
                  <div className="text-3xl font-black text-emerald-600">{baht(checkout.amount)}</div>
                </div>
                {branch.plan !== "starter" && branch.plan !== checkout.plan && (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700">
                    เปลี่ยนจาก {branch.plan.toUpperCase()} → {checkout.plan.toUpperCase()}: เริ่มนับวันใหม่จากวันนี้ (ไม่คืนเงินส่วนที่เหลือของแพ็กเกจเดิม)
                  </div>
                )}
                {method === "qr" ? (
                  <>
                    {charge ? (
                      <QrPayment key={charge.id} charge={charge} test={status.gateway?.test ?? null} onPaid={onQrPaid} onRenew={() => void newCharge(checkout.plan)} onUseSlip={status.ready ? () => setMethod("slip") : undefined} />
                    ) : chargeError ? (
                      <div className="space-y-3">
                        <div className="p-2.5 rounded-xl bg-rose-500/10 text-rose-600 font-semibold">{chargeError}</div>
                        <button
                          onClick={() => void newCharge(checkout.plan)}
                          className="w-full py-2.5 rounded-xl border border-[var(--border)] hover:bg-[var(--subtle)] font-bold cursor-pointer"
                        >
                          ลองสร้าง QR อีกครั้ง
                        </button>
                        {status.ready && <SlipLink onClick={() => setMethod("slip")} />}
                      </div>
                    ) : (
                      <div className="py-16 flex flex-col items-center gap-3 text-[var(--muted)]">
                        <Loader2 className="w-8 h-8 animate-spin" /> กำลังสร้าง QR...
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {status.gateway?.ready && (
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 leading-relaxed">
                        ถ้าจ่ายผ่าน QR หน้าที่แล้วไปแล้ว <b>ไม่ต้องโอนซ้ำ</b>{" "}
                        <button onClick={() => setMethod("qr")} className="font-bold underline underline-offset-4 cursor-pointer">
                          กลับไปตรวจผล
                        </button>
                      </div>
                    )}
                    {/* คอม: จ่ายเงิน | ส่งสลิป ข้างกัน · มือถือ: เรียงบนลงล่าง */}
                    <div className="grid gap-5 md:grid-cols-2">
                      <section className="space-y-3">
                        <h5 className="text-sm font-bold">1. สแกนจ่ายด้วยแอปธนาคาร</h5>
                        <div className="flex flex-col items-center gap-1 p-3 rounded-xl bg-white border border-[var(--border)]">
                          {checkout.qr && <img src={checkout.qr} alt="PromptPay QR" className="w-52 h-52" />}
                          <div className="text-slate-700 font-semibold">{status.promptpayName || "PAKDEE"}</div>
                          <div className="text-slate-500 font-mono">พร้อมเพย์ {status.promptpayNumber}</div>
                          {checkout.qr && (
                            <a href={checkout.qr} download="PAKDEE-QR.png" className="mt-1 inline-flex items-center gap-1.5 text-emerald-700 font-semibold underline underline-offset-4 md:hidden">
                              <Download className="w-3.5 h-3.5" /> บันทึกรูป QR
                            </a>
                          )}
                        </div>
                        <p className="text-center text-[var(--muted)]">โอนยอด {baht(checkout.amount)} พอดี แล้วบันทึกสลิปไว้</p>
                      </section>
                      <section className="space-y-3">
                        <h5 className="text-sm font-bold">2. ส่งสลิป</h5>
                        <PhoneSlip key={`${checkout.plan}-${period}`} plan={checkout.plan} period={period} onPaid={onQrPaid} />
                        <label className="flex flex-col items-center justify-center gap-1 p-4 rounded-xl border-2 border-dashed border-[var(--border)] cursor-pointer hover:bg-[var(--subtle)]">
                          {slip ? (
                            <img src={slip} alt="สลิป" className="max-h-48 rounded-lg" />
                          ) : (
                            <>
                              <Upload className="w-5 h-5 text-[var(--muted)]" />
                              <span className="font-semibold">
                                <span className="hidden md:inline">หรือแนบรูปจากคอมเครื่องนี้</span>
                                <span className="md:hidden">แนบรูปสลิป</span>
                              </span>
                              <span className="text-[10px] text-[var(--muted)]">JPG / PNG ไม่เกิน 5MB</span>
                            </>
                          )}
                          <input type="file" accept="image/*" className="hidden" onChange={(e) => onPickSlip(e.target.files?.[0])} />
                        </label>
                        {payError && <div className="p-2.5 rounded-xl bg-rose-500/10 text-rose-600 font-semibold">{payError}</div>}
                        <button
                          onClick={pay}
                          disabled={!slip || paying}
                          className={`w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-40 cursor-pointer ${slip ? "" : "md:hidden"}`}
                        >
                          {paying ? "กำลังตรวจสลิป..." : "ยืนยันการชำระ"}
                        </button>
                        <p className="text-center text-[var(--muted)]">สลิปผ่านแล้ว ระบบเปิดแพ็กเกจให้ทันที</p>
                      </section>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
