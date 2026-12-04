"use client";

import React, { useState } from "react";
import { Invoice } from "@/types/dormitory";
import { Printer, Send, Check } from "lucide-react";
import { formatCurrency, formatDateThai } from "@/lib/utils";

interface ReceiptsListViewProps {
  invoices: Invoice[];
  onOpenReceipt: (invoice: Invoice) => void;
  /** ส่งใบเสร็จของบิลนี้เข้า LINE ผู้เช่า — คืนค่า true ถ้าส่งสำเร็จ */
  onSendReceiptLine?: (invoice: Invoice) => Promise<boolean>;
}

const METHOD_LABEL: Record<string, string> = {
  cash: "เงินสด",
  transfer: "โอนเงิน",
  promptpay: "พร้อมเพย์",
  credit_card: "บัตรเครดิต",
};

/** ประเภทบิลของใบเสร็จ (ผู้ใช้ขอ 2026-12-04: บอกว่าเป็นมัดจำหรือค่าอะไร) */
function receiptKind(inv: Invoice): { label: string; cls: string } {
  const no = inv.invoiceNumber || "";
  const teal = "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800";
  const violet = "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800";
  const emerald = "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800";
  const rose = "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800";
  if (no.startsWith("INV-DBK-")) return { label: "ค่าจองห้อง (รายวัน)", cls: teal };
  if (no.startsWith("INV-DCI-")) {
    const hasDeposit = inv.items?.some((it) => /มัดจำ|ประกัน/.test(it.name || "") && Number(it.amount) > 0);
    const hasRoom = inv.items?.some((it) => !/มัดจำ|ประกัน/.test(it.name || "") && Number(it.amount) > 0);
    const label = hasDeposit && hasRoom ? "ค่าห้อง + มัดจำคีย์การ์ด (เช็คอิน)" : hasDeposit ? "มัดจำคีย์การ์ด (เช็คอิน)" : "ค่าห้องส่วนที่เหลือ (เช็คอิน)";
    return { label, cls: teal };
  }
  if (no.startsWith("INV-DCO-")) return { label: "ค่าบริการเพิ่ม (เช็คเอาท์รายวัน)", cls: teal };
  if (no.startsWith("INV-D-")) return { label: "ค่าห้องรายวัน", cls: teal };
  if (no.startsWith("INV-OUT-")) return { label: "สรุปย้ายออก (หักเงินประกัน)", cls: rose };
  if (inv.invoiceType === "move_in") return { label: "แรกเข้า (เงินประกัน + ค่าเช่า)", cls: violet };
  if (inv.invoiceType === "custom") return { label: "บิลอื่น ๆ", cls: violet };
  return { label: "ค่าเช่ารายเดือน", cls: emerald };
}

export function ReceiptsListView({ invoices, onOpenReceipt, onSendReceiptLine }: ReceiptsListViewProps) {
  const paidInvoices = invoices.filter((i) => i.status === "paid");
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());

  const send = async (inv: Invoice) => {
    if (!onSendReceiptLine || sendingId) return;
    setSendingId(inv.id);
    try {
      const ok = await onSendReceiptLine(inv);
      if (ok) setSentIds((prev) => new Set(prev).add(inv.id));
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-bold text-[var(--foreground)] flex items-center gap-2">
            <Printer className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>ระบบออกใบเสร็จรับเงิน (Official Receipts)</span>
          </h3>
          <p className="text-xs text-[var(--muted)]">
            รายการบิลที่ชำระแล้ว พร้อมพิมพ์ใบเสร็จหรือส่งใบเสร็จเข้า LINE ผู้เช่า (รับเงินสดแล้ว ส่งใบเสร็จจากหน้านี้)
          </p>
        </div>
      </div>

      <div className="divide-y divide-[var(--border)] text-xs">
        {paidInvoices.length === 0 ? (
          <div className="py-8 text-center text-[var(--muted)]">
            ยังไม่มีรายการใบเสร็จรับเงินที่ชำระแล้วในขณะนี้
          </div>
        ) : (
          paidInvoices.map((inv) => (
            <div
              key={inv.id}
              className="py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-black/5 dark:hover:bg-white/5 px-2 rounded-xl transition"
            >
              <div>
                <span className="font-bold text-sm text-[var(--foreground)]">
                  REC-{inv.invoiceNumber.replace("INV-", "")}
                </span>{" "}
                - ห้อง {inv.roomNumber} ({inv.tenantName})
                {(() => {
                  const k = receiptKind(inv);
                  return (
                    <span className={`ml-1.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold border ${k.cls}`}>{k.label}</span>
                  );
                })()}
                {inv.paymentMethod && (
                  <span
                    className={`ml-1.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold border ${
                      inv.paymentMethod === "cash"
                        ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                        : "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                    }`}
                  >
                    {METHOD_LABEL[inv.paymentMethod] || inv.paymentMethod}
                  </span>
                )}
                <div className="text-[11px] text-[var(--muted)]">
                  ชำระเมื่อ {inv.paidAt ? formatDateThai(inv.paidAt) : "-"} • ยอดเงิน{" "}
                  {formatCurrency(inv.totalAmount)}
                </div>
                {inv.items && inv.items.length > 0 && (
                  <div className="text-[11px] text-[var(--muted)]">
                    {inv.items
                      .filter((it) => Number(it.amount) !== 0)
                      .map((it) => `${it.name} ${formatCurrency(Number(it.amount) || 0)}`)
                      .join(" · ")}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {onSendReceiptLine && (
                  <button
                    type="button"
                    onClick={() => send(inv)}
                    disabled={sendingId === inv.id}
                    className={`px-3 py-1.5 rounded-xl font-semibold transition cursor-pointer flex items-center gap-1.5 border disabled:opacity-60 disabled:cursor-wait ${
                      sentIds.has(inv.id)
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                        : "bg-[#06C755] hover:bg-[#05b34c] text-white border-transparent"
                    }`}
                    title="ส่งใบเสร็จรับเงินเข้า LINE ของผู้เช่าห้องนี้"
                  >
                    {sentIds.has(inv.id) ? <Check className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                    <span>
                      {sendingId === inv.id ? "กำลังส่ง..." : sentIds.has(inv.id) ? "ส่งแล้ว (ส่งซ้ำ)" : "ส่งเข้า LINE"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenReceipt(inv)}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-xl font-semibold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>พิมพ์ใบเสร็จ</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
