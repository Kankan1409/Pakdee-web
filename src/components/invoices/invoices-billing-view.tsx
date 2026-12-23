"use client";

import React, { useState, useMemo } from "react";
import { Invoice } from "@/types/dormitory";
import { useFailedSlips } from "@/lib/use-failed-slips";
import {
  Receipt,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Send,
  Plus,
  ChevronRight,
  Search,
  Check,
  QrCode,
  Eye,
  X,
  FileText,
  Image as ImageIcon,
} from "lucide-react";
import { buildYearMonthsList, formatCurrency, formatMonthThai, normalizeYearMonth } from "@/lib/utils";
import { shortSlipReason } from "@/lib/slip-reason";

interface InvoicesBillingViewProps {
  invoices: Invoice[];
  isSendingLineBatch?: boolean;
  onSendLineAllInvoices: () => void;
  onGenerateMonthlyInvoices: (targetMonth?: string) => void;
  onMarkAsPaid: (invoiceId: string) => void;
  onOpenInvoiceModal: (invoice: Invoice) => void;
  onShowToast: (message: string, type: "success" | "error" | "info" | "warning") => void;
  /** Current branch name shown on documents/payment info */
  propertyName?: string;
  /** Current branch id, used to load slips that failed Slip2Go verification */
  propertyId?: string;
  /** If set, the "generate monthly invoices" button is disabled and this text explains why */
  generateBlockedReason?: string;
  /** Tenant asked to defer this bill; it will be carried into next month's bill */
  onDeferInvoice?: (invoiceId: string) => void;
}

/** สถานะบิลสำหรับตัวกรอง: ค้างชำระ = ยังไม่จ่ายครบ (รวมเกินกำหนด / จ่ายบางส่วน / ผ่อนผัน) ไม่นับที่ยกไปบิลใหม่ / ยกเลิก */
function matchesStatus(inv: Invoice, f: string): boolean {
  if (f === "all") return true;
  if (f === "unpaid") return !["paid", "carried_forward", "cancelled", "pending_review"].includes(inv.status);
  return inv.status === f;
}

export function InvoicesBillingView({
  invoices,
  isSendingLineBatch = false,
  onSendLineAllInvoices,
  onGenerateMonthlyInvoices,
  onMarkAsPaid,
  onOpenInvoiceModal,
  onShowToast,
  propertyName = "",
  propertyId = "",
  generateBlockedReason = "",
  onDeferInvoice,
}: InvoicesBillingViewProps) {
  const [monthFilter, setMonthFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  // กรองสถานะบิล (ผู้ใช้ขอ 2026-12-03): ค้างชำระ = ยังไม่จ่ายครบ (ไม่นับที่ยกไปบิลใหม่ / ยกเลิก)
  const [statusFilter, setStatusFilter] = useState<"all" | "unpaid" | "pending_review" | "paid" | "carried_forward">("all");
  const [selectedSlipInvoice, setSelectedSlipInvoice] = useState<Invoice | null>(null);

  // Latest failed Slip2Go check per bill (fake, duplicate, wrong amount, ...). Display only.
  const { byInvoiceNumber: failedSlipByInvoice } = useFailedSlips(propertyId, invoices);
  // ไม่มีบิลค้าง = ปิดปุ่ม "ส่ง LINE ทุกห้องที่มีบิลค้าง" (เงื่อนไขเดียวกับ handleSendLineAllInvoices ใน page.tsx — 2026-12-22)
  const unpaidForLineCount = invoices.filter((i) => i.status !== "paid" && i.status !== "carried_forward").length;

  // Pre-populate all 12 billing months (January - December) even when no invoices exist yet
  const invoiceMonths = useMemo(() => {
    return buildYearMonthsList(
      invoices.map((i) => (i.billingDate && i.billingDate.length >= 7 ? i.billingDate.slice(0, 7) : ""))
    );
  }, [invoices]);

  const displayedInvoices = useMemo(() => {
    return invoices.filter((i) => {
      let matchMonth = true;
      if (monthFilter !== "all") {
        const invYm = normalizeYearMonth(i.billingDate) || (i.billingDate || "").slice(0, 7);
        matchMonth = invYm === monthFilter;
      }
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        i.invoiceNumber.toLowerCase().includes(q) ||
        i.roomNumber.toLowerCase().includes(q) ||
        i.tenantName.toLowerCase().includes(q);
      return matchMonth && matchSearch && matchesStatus(i, statusFilter);
    })
      // บิลใหม่สุดอยู่บนเสมอ (ข้อมูลที่โหลดจากฐานข้อมูลไม่เรียงลำดับ บิลที่เพิ่งออกเลยไปจมอยู่ล่าง ๆ)
      .sort((a, b) => {
        const ma = normalizeYearMonth(a.billingDate) || (a.billingDate || "").slice(0, 7);
        const mb = normalizeYearMonth(b.billingDate) || (b.billingDate || "").slice(0, 7);
        if (ma !== mb) return mb.localeCompare(ma);
        return String(b.id).localeCompare(String(a.id), undefined, { numeric: true });
      });
  }, [invoices, monthFilter, searchQuery, statusFilter]);

  // บิลที่ "ยกไปบิลใหม่" แล้ว ยอดของมันอยู่ในบิลใหม่ (รายการ "ยอดค้างชำระเดือนที่แล้ว") — ถ้านับด้วยจะซ้ำ
  // บิลที่ยกเลิกก็ไม่นับ · ใช้ countable สำหรับยอดเรียกเก็บรวม / ค้างชำระ / % จัดเก็บ (ผู้ใช้แจ้ง 2026-12-03)
  const countable = displayedInvoices.filter((i) => i.status !== "carried_forward" && i.status !== "cancelled");
  const invBilled = countable.reduce((acc, i) => acc + i.totalAmount, 0);
  const invPaid = countable
    .filter((i) => i.status === "paid")
    .reduce((acc, i) => acc + i.totalAmount, 0);
  const invOverdue = countable
    .filter((i) => i.status !== "paid")
    .reduce((acc, i) => acc + i.totalAmount, 0);
  const invPaidCount = countable.filter((i) => i.status === "paid").length;
  const invOverdueCount = countable.filter((i) => i.status !== "paid").length;
  const invCollectionRate = invBilled > 0 ? Math.round((invPaid / invBilled) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* 3 Top Financial KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Card 1: Paid */}
        <div className="bg-[var(--card)] border border-[var(--border)] p-5 rounded-2xl shadow-xs transition hover:border-emerald-500/50">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span>รายรับที่รับชำระแล้ว (Paid)</span>
            </span>
            <span className="text-[10px] font-bold bg-emerald-500/15 text-emerald-600 px-2 py-0.5 rounded-full">
              {invPaidCount} บิล
            </span>
          </div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-2">
            {formatCurrency(invPaid)}
          </div>
          <div className="text-xs text-[var(--muted)] mt-1.5">
            อัตราการจัดเก็บ: <strong className="text-emerald-600 font-bold">{invCollectionRate}%</strong> ของยอดเรียกเก็บ
          </div>
        </div>

        {/* Card 2: Overdue */}
        <div className="bg-[var(--card)] border border-[var(--border)] p-5 rounded-2xl shadow-xs transition hover:border-rose-500/50">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span className="font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-rose-500" />
              <span>ยอดค้างชำระ (Pending / Overdue)</span>
            </span>
            <span className="text-[10px] font-bold bg-rose-500/15 text-rose-600 px-2 py-0.5 rounded-full">
              {invOverdueCount} บิล
            </span>
          </div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-2">
            {formatCurrency(invOverdue)}
          </div>
          <div className="text-xs text-[var(--muted)] mt-1.5">
            {invOverdueCount > 0 ? `มี ${invOverdueCount} บิลรอการชำระหรือแนบสลิป` : "ไม่มีบิลค้างชำระ ✓"}
          </div>
        </div>

        {/* Card 3: Total Billed */}
        <div className="bg-[var(--card)] border border-[var(--border)] p-5 rounded-2xl shadow-xs transition hover:border-indigo-500/50">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span className="font-semibold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-indigo-500" />
              <span>ยอดเรียกเก็บรวมรอบบิล (Billed)</span>
            </span>
            <span className="text-[10px] font-bold bg-indigo-500/15 text-indigo-600 px-2 py-0.5 rounded-full">
              {countable.length} บิล
            </span>
          </div>
          <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-2">
            {formatCurrency(invBilled)}
          </div>
          <div className="text-xs text-[var(--muted)] mt-1.5">
            รวมค่าเช่า ค่าน้ำ ค่าไฟ และค่าบริการ
          </div>
        </div>
      </div>

      {/* Filter and Invoices List Table */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[var(--foreground)] flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>รายการใบแจ้งหนี้ & การชำระเงิน</span>
            </h3>
            <p className="text-xs text-[var(--muted)]">
              ออกบิลอัตโนมัติพร้อมสร้าง Dynamic PromptPay QR Code และส่งเข้า LINE ผู้เช่า
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSendLineAllInvoices}
              disabled={isSendingLineBatch || unpaidForLineCount === 0}
              className="bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold px-4 py-2 rounded-xl transition cursor-pointer shadow-sm flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-emerald-700"
              title={
                unpaidForLineCount === 0
                  ? "ไม่มีบิลค้างชำระ — ไม่มีอะไรต้องส่ง"
                  : "ส่งบิลแจ้งหนี้พร้อม Dynamic PromptPay QR Code เข้า LINE ผู้เช่าทุกห้องที่มีบิลค้าง"
              }
            >
              <Send className={`w-3.5 h-3.5 ${isSendingLineBatch ? "animate-spin" : ""}`} />
              <span>{isSendingLineBatch ? "กำลังส่ง LINE..." : "📱 ส่ง LINE ทุกห้องที่มีบิลค้าง"}</span>
            </button>
            <button
              type="button"
              onClick={() => onGenerateMonthlyInvoices(monthFilter !== "all" ? monthFilter : undefined)}
              disabled={Boolean(generateBlockedReason)}
              title={generateBlockedReason || undefined}
              className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-4 py-2 rounded-xl transition cursor-pointer shadow-sm flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-emerald-600"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>⚡ คำนวณและออกบิลรอบเดือน</span>
            </button>
          </div>
          {generateBlockedReason && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">{generateBlockedReason}</p>
          )}
          {unpaidForLineCount === 0 && (
            <p className="text-[11px] text-[var(--muted)]">ไม่มีบิลค้างชำระ — ปุ่มส่ง LINE จะใช้ได้เมื่อมีบิลค้าง</p>
          )}
          </div>
        </div>

        {/* Filter Toolbar: Month Selector + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1 pb-1">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                aria-label="กรองรอบเดือนใบแจ้งหนี้"
                className="bg-[var(--subtle)] border border-[var(--border)] text-[var(--foreground)] text-xs font-semibold rounded-xl px-3 py-1.5 pr-8 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 transition cursor-pointer appearance-none"
              >
                <option value="all">ทุกรอบเดือน (ทั้งหมด - All Time)</option>
                {invoiceMonths.map((ym) => {
                  const monthCount = invoices.filter(
                    (i) => (normalizeYearMonth(i.billingDate) || (i.billingDate || "").slice(0, 7)) === ym
                  ).length;
                  const isCurrent = ym === new Date().toISOString().slice(0, 7);
                  return (
                    <option key={ym} value={ym}>
                      {formatMonthThai(ym)} {monthCount > 0 ? `(${monthCount} บิล)` : ""} {isCurrent ? "★ เดือนปัจจุบัน" : ""}
                    </option>
                  );
                })}
              </select>
              <ChevronRight className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 rotate-90 text-[var(--muted)] pointer-events-none" />
            </div>

            <div className="relative">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                aria-label="กรองสถานะบิล"
                className={`border text-xs font-semibold rounded-xl px-3 py-1.5 pr-8 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 transition cursor-pointer appearance-none ${
                  statusFilter === "unpaid"
                    ? "bg-rose-500/10 border-rose-400/60 text-rose-700 dark:text-rose-300"
                    : statusFilter !== "all"
                    ? "bg-emerald-500/10 border-emerald-400/60 text-emerald-700 dark:text-emerald-300"
                    : "bg-[var(--subtle)] border-[var(--border)] text-[var(--foreground)]"
                }`}
              >
                {(
                  [
                    ["all", "ทุกสถานะ"],
                    ["unpaid", "ค้างชำระ"],
                    ["pending_review", "รอตรวจสลิป"],
                    ["paid", "ชำระแล้ว"],
                    ["carried_forward", "ยกไปบิลใหม่"],
                  ] as const
                ).map(([v, label]) => {
                  const n = invoices.filter((i) => matchesStatus(i, v)).length;
                  return (
                    <option key={v} value={v}>
                      {label}
                      {v !== "all" ? ` (${n})` : ""}
                    </option>
                  );
                })}
              </select>
              <ChevronRight className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 rotate-90 text-[var(--muted)] pointer-events-none" />
            </div>

            {monthFilter !== "all" && (
              <button
                type="button"
                onClick={() => setMonthFilter("all")}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/20 transition cursor-pointer"
              >
                ล้างตัวกรองเดือน
              </button>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input
              type="text"
              placeholder="ค้นหาห้อง / ผู้เช่า / เลขที่บิล..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[var(--subtle)] border border-[var(--border)] rounded-xl pl-8.5 pr-3 py-1.5 text-xs text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-emerald-500/30 transition"
            />
          </div>
        </div>

        <div className="divide-y divide-[var(--border)] text-xs">
          {displayedInvoices.length === 0 ? (
            <div className="py-8 text-center text-[var(--muted)] space-y-1">
              <div>ไม่พบรายการใบแจ้งหนี้ที่ตรงกับเงื่อนไข</div>
              {monthFilter !== "all" && (
                <div className="text-[11px] text-emerald-600">
                  รอบเดือน {formatMonthThai(monthFilter)} ยังไม่มีบิล คลิก &quot;คำนวณและออกบิลรอบเดือน&quot; เพื่อสร้างบิล
                </div>
              )}
            </div>
          ) : (
            displayedInvoices.map((inv) => (
              <div
                key={inv.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-black/5 dark:hover:bg-white/5 px-2 rounded-xl transition"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-[var(--foreground)]">
                      {inv.invoiceNumber} (ห้อง {inv.roomNumber})
                    </span>
                    <span className="text-slate-600 dark:text-slate-400 font-medium">
                      - {inv.tenantName}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--muted)] mt-0.5 flex items-center gap-2 flex-wrap">
                    <span>
                      ยอดรวม: <span className="font-semibold text-[var(--foreground)]">{formatCurrency(inv.totalAmount)}</span>
                    </span>
                    <span>|</span>
                    <span>กำหนดชำระ: {inv.dueDate || "5 ของเดือน"}</span>
                    <span>|</span>
                    <span>รอบบิล: {inv.billingDate || "-"}</span>
                    <span>|</span>
                    {inv.lineDeliveryStatus === "sent" ? (
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                        ✓ ส่ง LINE แล้ว {inv.lineSentAt ? `(${inv.lineSentAt})` : ""}
                      </span>
                    ) : inv.lineDeliveryStatus === "pending_link" ? (
                      <span
                        className="text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/30"
                        title="ห้องนี้ยังไม่ผูก LINE — บิลยังไม่ถึงผู้เช่า ระบบจะส่งให้อัตโนมัติเมื่อผู้เช่าผูก LINE"
                      >
                        ⏳ รอผูก LINE (ยังไม่ได้ส่ง)
                      </span>
                    ) : inv.lineDeliveryStatus === "failed" ? (
                      <span
                        className="text-[10px] font-bold text-rose-700 dark:text-rose-300 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/30"
                        title={inv.lineDeliveryError || "LINE ปฏิเสธการส่ง"}
                      >
                        ✕ ส่ง LINE ไม่สำเร็จ{inv.lineDeliveryError ? `: ${inv.lineDeliveryError.slice(0, 40)}` : ""}
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 bg-slate-500/10 px-2 py-0.5 rounded-full">
                        ยังไม่ได้ส่ง LINE
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {inv.status === "carried_forward" ? (
                    // ยกยอดไปรวมกับบิลถัดไปแล้ว: แสดง chip เดียว ไม่มีปุ่มรับชำระ (ต้องไปจ่ายที่บิลใหม่)
                    (() => {
                      const carriedInto = invoices.find((other) =>
                        (other.items || []).some((it) =>
                          it.name.startsWith("ยอดค้างชำระยกมา") && it.name.includes(`(${inv.invoiceNumber})`)
                        )
                      );
                      return (
                        <span
                          className="bg-rose-500/15 text-rose-600 dark:text-rose-400 font-semibold px-2.5 py-1 rounded-lg"
                          title="ยอดของบิลนี้ถูกยกไปรวมกับบิลถัดไปแล้ว ให้ชำระที่บิลใหม่"
                        >
                          ค้างชำระ → ยกไป {carriedInto ? carriedInto.invoiceNumber : "บิลถัดไป"}
                        </span>
                      );
                    })()
                  ) : (
                  <>
                  {/* Why the tenant's latest slip failed Slip2Go (only for unpaid bills) */}
                  {failedSlipByInvoice.get(inv.invoiceNumber) && (
                    <span
                      className="max-w-[260px] truncate bg-rose-500/10 text-rose-700 dark:text-rose-300 font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 border border-rose-500/30 text-xs"
                      title={`สลิปไม่ผ่าน: ${failedSlipByInvoice.get(inv.invoiceNumber)!.slip.rejection_reason}`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {/* chip สั้น ๆ — ข้อความเต็มอยู่ใน tooltip (ผู้เช่าได้ข้อความเต็มทาง LINE) */}
                      <span className="truncate">
                        สลิปไม่ผ่าน: {shortSlipReason(failedSlipByInvoice.get(inv.invoiceNumber)!.slip.rejection_reason)}
                      </span>
                    </span>
                  )}
                  {inv.status === "paid" ? (
                    // มีสลิปจริง (ส่งทาง LINE / Slip2Go ตรวจ) → ชำระแล้ว + ปุ่มดูสลิป · ยืนยันด้วยมือ → ชำระแล้วอย่างเดียว
                    inv.slipUrl || inv.slipVerifiedBy === "ai" ? (
                      <div className="flex items-center gap-1.5">
                        <span className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> ชำระแล้ว
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedSlipInvoice(inv)}
                          className="px-2.5 py-1 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 font-bold text-xs flex items-center gap-1 border border-blue-500/25 transition cursor-pointer"
                          title="ดูสลิปโอนเงินที่ AI ตรวจสอบแล้ว"
                        >
                          <Eye className="w-3.5 h-3.5 text-blue-500" />
                          <span>ดูสลิป</span>
                        </button>
                      </div>
                    ) : (
                      <span className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> ชำระแล้ว
                      </span>
                    )
                  ) : (
                    <>
                      {inv.slipStatus === "action_needed" ? (
                        <div className="flex items-center gap-1.5">
                          <span
                            className="bg-rose-500/15 text-rose-700 dark:text-rose-300 font-bold px-2.5 py-1 rounded-lg flex items-center gap-1 border border-rose-500/30 text-xs"
                            title={inv.slipRejectReason || "สลิปไม่ผ่านการตรวจสอบ"}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                            <span>สลิปไม่ผ่าน AI</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedSlipInvoice(inv)}
                            className="px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 font-bold text-xs flex items-center gap-1 border border-rose-500/25 transition cursor-pointer"
                            title="ดูสาเหตุและสลิปที่ถูกปฏิเสธ"
                          >
                            <Eye className="w-3.5 h-3.5 text-rose-500" />
                            <span>ตรวจสลิป</span>
                          </button>
                        </div>
                      ) : inv.status === "deferred" ? (
                        <span
                          className="bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold px-2.5 py-1 rounded-lg border border-amber-500/30"
                          title="ผู้เช่าขอค้างชำระ ยอดจะถูกยกไปรวมกับบิลเดือนถัดไปตอนคำนวณบิล (คิดค่าปรับชำระล่าช้า)"
                        >
                          ขอค้างชำระ · รอยกไปบิลถัดไป
                        </span>
                      ) : onDeferInvoice && /^INV-\d{6}-/.test(inv.invoiceNumber) ? (
                        // ค้างชำระ + ปุ่มขอค้างชำระ รวมเป็นอันเดียว: กดเพื่อยกยอดไปรวมกับบิลถัดไป
                        <button
                          type="button"
                          onClick={() => onDeferInvoice(inv.id)}
                          className="bg-rose-500/15 hover:bg-amber-500/20 text-rose-600 dark:text-rose-400 hover:text-amber-700 dark:hover:text-amber-300 font-semibold px-2.5 py-1 rounded-lg border border-rose-500/25 hover:border-amber-500/40 transition cursor-pointer"
                          title="กดเมื่อผู้เช่าขอค้างชำระ ยอดจะถูกยกไปรวมกับบิลถัดไป (คิดค่าปรับชำระล่าช้า)"
                        >
                          ค้างชำระ
                        </button>
                      ) : (
                        <span className="bg-rose-500/15 text-rose-600 dark:text-rose-400 font-semibold px-2.5 py-1 rounded-lg">
                          ค้างชำระ
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onMarkAsPaid(inv.id)}
                        className="bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer flex items-center gap-1 shadow-xs"
                        title="รับชำระเงินสดต่อหน้า หรือยืนยันการรับชำระทันที"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>ทำเครื่องหมายว่าชำระแล้ว</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenInvoiceModal(inv)}
                    className="bg-[var(--subtle)] hover:bg-[var(--border)] text-[var(--foreground)] px-2.5 py-1 rounded-lg font-semibold border border-[var(--border)] transition cursor-pointer flex items-center gap-1"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>ดูบิล / QR</span>
                  </button>
                  </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Slip Viewer Modal */}
      {selectedSlipInvoice && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs transition-opacity"
            onClick={() => setSelectedSlipInvoice(null)}
          />
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl z-10 animate-in zoom-in-95 fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)] mb-4">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono font-bold text-xs">
                  ห้อง {selectedSlipInvoice.roomNumber}
                </span>
                <h3 className="text-sm font-bold text-[var(--foreground)]">
                  หลักฐานสลิปโอนเงิน (AI ตรวจสอบผ่านแล้ว ✓)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSlipInvoice(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Real Slip Image or Card */}
            {selectedSlipInvoice.slipUrl && selectedSlipInvoice.slipUrl.startsWith("/slips/") ? (
              <div className="bg-slate-950/90 rounded-2xl p-3 border border-slate-800 flex flex-col justify-between text-white space-y-2 mb-3">
                <div className="w-full flex items-center justify-between text-[11px] pb-1.5 border-b border-white/10">
                  <span className="font-bold text-slate-300 flex items-center gap-1">
                    <ImageIcon className="w-3.5 h-3.5 text-blue-400" />
                    <span>ไฟล์สลิปจริงที่แนบมา</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                    selectedSlipInvoice.slipStatus === "action_needed"
                      ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                      : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                  }`}>
                    {selectedSlipInvoice.slipStatus === "action_needed" ? "ตรวจไม่ผ่าน" : "ยืนยันผ่าน 100%"}
                  </span>
                </div>
                <div className="relative w-full flex items-center justify-center py-1 max-h-[380px] overflow-hidden rounded-xl bg-black/40">
                  <img
                    src={selectedSlipInvoice.slipUrl}
                    alt="รูปภาพสลิปจริง"
                    className="max-h-[360px] w-auto object-contain rounded-lg shadow-md hover:scale-105 transition-transform cursor-pointer"
                    onClick={() => window.open(selectedSlipInvoice.slipUrl, "_blank")}
                    title="คลิกเพื่อเปิดดูรูปขนาดเต็ม"
                  />
                </div>
                <div className="w-full space-y-1 text-[11px] bg-white/5 p-2.5 rounded-xl border border-white/10">
                  <div className="flex justify-between">
                    <span className="text-slate-400">ธนาคาร:</span>
                    <span className="font-bold text-emerald-400">{selectedSlipInvoice.slipBank || "ธนาคารพาณิชย์"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">รหัสธุรกรรม (Ref):</span>
                    <span className="font-mono text-amber-300 font-bold">{selectedSlipInvoice.slipTransRef || "-"}</span>
                  </div>
                </div>
              </div>
            ) : (
            <div className="bg-[var(--subtle)] border border-[var(--border)] p-5 rounded-2xl space-y-3 text-xs">
              <div className="font-bold text-[var(--foreground)]">ไม่มีรูปสลิปแนบในบิลนี้</div>
              <div className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">ยอดชำระ:</span>
                  <span className="font-bold">฿{(selectedSlipInvoice.paidAmount || selectedSlipInvoice.totalAmount).toLocaleString("th-TH", { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">ธนาคาร:</span>
                  <span className="font-semibold">{selectedSlipInvoice.slipBank || "-"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">วันเวลาที่ชำระ:</span>
                  <span className="font-mono text-[11px]">{selectedSlipInvoice.paidAt || "-"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">รหัสอ้างอิง:</span>
                  <span className="font-mono text-[11px]">{selectedSlipInvoice.slipTransRef || "-"}</span>
                </div>
              </div>
            </div>
            )}

            <div className="flex items-center justify-end gap-2.5 mt-4 pt-3 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setSelectedSlipInvoice(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold hover:bg-[var(--subtle)] transition cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
              <button
                type="button"
                onClick={() => {
                  const inv = selectedSlipInvoice;
                  setSelectedSlipInvoice(null);
                  onOpenInvoiceModal(inv);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md transition cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>ดูใบแจ้งหนี้ / ใบเสร็จ</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
