"use client";

import React, { useState } from "react";
import { RepairItem, Room } from "@/types/dormitory";
import { Copy, Printer, Wrench, X } from "lucide-react";
import { copyText } from "@/lib/copy-text";

/** วันที่แจ้ง/เสร็จ: ข้อมูลจากฐานเป็น ISO → แสดงแบบไทย, ถ้าเป็นข้อความไทยอยู่แล้วแสดงตามเดิม */
function parseRepairDate(value?: string): Date | null {
  if (!value) return null;
  const v = value.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) {
    // นัดซ่อม "YYYY-MM-DDTHH:mm" ไม่มีโซนเวลา = เวลาไทย
    const d = new Date(/T\d{2}:\d{2}$/.test(v) ? `${v}:00+07:00` : v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // ข้อความไทย "2/12/2569 10:14:23" หรือ "2/12/69 10:14 น."
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[,\s]+(\d{1,2}):(\d{2}))?/);
  if (m) {
    let year = parseInt(m[3], 10);
    if (year < 100) year += 2500;
    if (year > 2400) year -= 543;
    const d = new Date(`${year}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}T${(m[4] || "00").padStart(2, "0")}:${m[5] || "00"}:00+07:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** วันที่แบบเดียวกันทั้งหน้า: "2 ธ.ค. 69 · 10:02 น." */
export function formatRepairDate(value?: string): string {
  if (!value) return "-";
  const d = parseRepairDate(value);
  if (!d) return value;
  const date = d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" });
  const time = d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
  return `${date} · ${time} น.`;
}

export const REPAIR_CATEGORY_LABEL: Record<RepairItem["category"], string> = {
  air: "❄️ เครื่องปรับอากาศ",
  plumbing: "💧 ระบบประปา/สุขภัณฑ์",
  electric: "⚡ ไฟฟ้า/แสงสว่าง",
  furniture: "🪑 เฟอร์นิเจอร์/ประตู",
  other: "🔧 งานซ่อมทั่วไป",
};

const PRIORITY_LABEL: Record<RepairItem["priority"], string> = {
  normal: "ปกติ",
  urgent: "ด่วน",
  emergency: "ฉุกเฉิน",
};

/** ผู้แจ้ง: จากใบแจ้งซ่อม → ผู้เช่าที่อยู่ห้องนั้นตอนนี้ */
export function repairReporter(repair: RepairItem, rooms: Room[]) {
  const room = rooms.find((r) => r.roomNumber === repair.roomNumber);
  const fromNote = repair.description.match(/แจ้งผ่าน LINE OA โดย\s*(.+)$/)?.[1]?.trim();
  return {
    name: repair.tenantName || fromNote || room?.currentTenant?.fullName || "-",
    phone: repair.tenantPhone || (room?.currentTenant?.phone && room.currentTenant.phone !== "-" ? room.currentTenant.phone : "") || "-",
    viaLine: /แจ้งผ่าน LINE/.test(repair.description),
  };
}

/** ข้อความใบงานสำหรับส่งช่าง (คัดลอกไปวางใน LINE) */
function workOrderText(r: RepairItem, reporter: { name: string; phone: string }, branchName: string) {
  return [
    `🔧 ใบงานซ่อม ${r.id} — ${branchName}`,
    `ห้อง: ${r.roomNumber}`,
    `ผู้แจ้ง: ${reporter.name}${reporter.phone !== "-" ? ` (โทร ${reporter.phone})` : ""}`,
    `หมวด: ${REPAIR_CATEGORY_LABEL[r.category]}`,
    `อาการเสีย: ${r.title}`,
    r.workNotes ? `อาการ / รายละเอียด: ${r.workNotes}` : "",
    `ความเร่งด่วน: ${PRIORITY_LABEL[r.priority]}`,
    r.appointmentAt ? `นัดเข้าซ่อม: ${r.appointmentAt}` : "",
    r.technicianName ? `ช่าง: ${r.technicianName}${r.technicianPhone ? ` (${r.technicianPhone})` : ""}` : "",
    `แจ้งเมื่อ: ${formatRepairDate(r.reportedAt)}`,
    r.photos?.length ? `รูปจุดที่เสีย:\n${r.photos.filter((p) => !p.startsWith("data:")).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function RepairWorkOrderModal({
  repair,
  rooms,
  branchName,
  onClose,
  onSave,
}: {
  repair: RepairItem;
  rooms: Room[];
  branchName: string;
  onClose: () => void;
  onSave: (patch: Partial<Omit<RepairItem, "id">>) => Promise<void> | void;
}) {
  const reporter = repairReporter(repair, rooms);
  const [title, setTitle] = useState(repair.title);
  const [category, setCategory] = useState<RepairItem["category"]>(repair.category);
  const [priority, setPriority] = useState<RepairItem["priority"]>(repair.priority || "normal");
  const [workNotes, setWorkNotes] = useState(repair.workNotes || "");
  const [technicianName, setTechnicianName] = useState(repair.technicianName || "");
  const [technicianPhone, setTechnicianPhone] = useState(repair.technicianPhone || "");
  const [appointmentAt, setAppointmentAt] = useState(repair.appointmentAt || "");
  const [cost, setCost] = useState<number>(repair.cost || 0);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const draft: RepairItem = {
    ...repair,
    title,
    category,
    priority,
    workNotes: workNotes.trim() || undefined,
    technicianName: technicianName.trim() || undefined,
    technicianPhone: technicianPhone.trim() || undefined,
    appointmentAt: appointmentAt.trim() || undefined,
    cost,
  };
  const patchOf = (extra: Partial<RepairItem> = {}) => ({
    title: draft.title,
    category: draft.category,
    priority: draft.priority,
    workNotes: draft.workNotes,
    technicianName: draft.technicianName,
    technicianPhone: draft.technicianPhone,
    appointmentAt: draft.appointmentAt,
    cost: draft.cost,
    tenantName: repair.tenantName || (reporter.name !== "-" ? reporter.name : undefined),
    tenantPhone: repair.tenantPhone || (reporter.phone !== "-" ? reporter.phone : undefined),
    ...extra,
  });
  const save = async (extra: Partial<RepairItem> = {}) => {
    setSaving(true);
    try {
      await onSave(patchOf(extra));
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const copyForTechnician = async () => {
    if (await copyText(workOrderText(draft, reporter, branchName))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      window.prompt("คัดลอกข้อความนี้ไปส่งช่าง:", workOrderText(draft, reporter, branchName));
    }
  };

  const printWorkOrder = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const row = (k: string, v: string) => `<tr><th>${esc(k)}</th><td>${esc(v || "-")}</td></tr>`;
    w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>ใบงานซ่อม ${esc(repair.id)}</title>
<style>body{font-family:sans-serif;padding:24px;color:#0f172a}h1{font-size:20px;margin:0}h2{font-size:13px;color:#475569;margin:4px 0 16px}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left;vertical-align:top}th{width:30%;background:#f1f5f9}
.photos img{width:180px;height:180px;object-fit:cover;margin:6px;border:1px solid #cbd5e1;border-radius:6px}.sign{margin-top:40px;display:flex;justify-content:space-between;font-size:13px}</style></head><body>
<h1>ใบงานซ่อม ${esc(repair.id)}</h1><h2>${esc(branchName)} · พิมพ์เมื่อ ${esc(new Date().toLocaleString("th-TH"))}</h2>
<table>${row("ห้อง", draft.roomNumber)}${row("ผู้แจ้ง", reporter.name)}${row("เบอร์ผู้แจ้ง", reporter.phone)}${row("หมวด", REPAIR_CATEGORY_LABEL[draft.category])}
${row("อาการเสีย", draft.title)}${row("อาการ / รายละเอียด", draft.workNotes || "")}${row("ความเร่งด่วน", PRIORITY_LABEL[draft.priority])}
${row("นัดเข้าซ่อม", draft.appointmentAt || "")}${row("ช่าง", `${draft.technicianName || ""}${draft.technicianPhone ? ` (${draft.technicianPhone})` : ""}`)}
${row("แจ้งเมื่อ", formatRepairDate(draft.reportedAt))}${row("ผลการซ่อม / อะไหล่ที่ใช้", "")}${row("ค่าใช้จ่าย", draft.cost ? `${draft.cost.toLocaleString()} บาท` : "")}</table>
${draft.photos?.length ? `<div class="photos"><p><b>รูปจุดที่เสีย</b></p>${draft.photos.map((p) => `<img src="${esc(p)}">`).join("")}</div>` : ""}
<div class="sign"><div>ลงชื่อช่าง ........................................</div><div>ลงชื่อผู้แจ้ง/ผู้ตรวจรับ ........................................</div></div>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`);
    w.document.close();
  };

  const input = "w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-emerald-500/30";
  const label = "block text-[11px] font-semibold text-[var(--muted)] mb-1";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between p-4 border-b border-[var(--border)] bg-[var(--subtle)]">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-emerald-600" />
            <h3 className="font-bold text-sm text-[var(--foreground)]">
              ใบรับแจ้งซ่อม / ใบงานช่าง <span className="font-mono text-[var(--muted)]">{repair.id}</span>
            </h3>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--foreground)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* ข้อมูลจากผู้แจ้ง */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-slate-900 text-white">
              <div className="text-[10px] opacity-70">ห้อง</div>
              <div className="text-lg font-bold">{repair.roomNumber}</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--subtle)] border border-[var(--border)] col-span-1 sm:col-span-2">
              <div className="text-[10px] text-[var(--muted)]">ผู้แจ้ง {reporter.viaLine && "· ผ่าน LINE"}</div>
              <div className="font-bold text-[var(--foreground)]">{reporter.name}</div>
              <div className="text-[var(--muted)]">โทร {reporter.phone}</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--subtle)] border border-[var(--border)]">
              <div className="text-[10px] text-[var(--muted)]">แจ้งเมื่อ</div>
              <div className="font-semibold text-[var(--foreground)]">{formatRepairDate(repair.reportedAt)}</div>
            </div>
          </div>

          {repair.photos && repair.photos.length > 0 && (
            <div>
              <div className={label}>รูปจุดที่เสีย ({repair.photos.length} รูป) — กดเพื่อดูรูปเต็ม</div>
              <div className="flex flex-wrap gap-2">
                {repair.photos.map((src, idx) => (
                  <a key={idx} href={src} target="_blank" rel="noopener noreferrer" className="block w-24 h-24 rounded-xl overflow-hidden border border-[var(--border)] hover:ring-2 hover:ring-emerald-500">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={`รูปที่ ${idx + 1}`} className="w-full h-full object-cover" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* ซ่อมอะไร */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className={label}>อาการเสีย (ที่ผู้เช่าแจ้ง)</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} className={input} />
            </div>
            <div>
              <label className={label}>หมวดงานซ่อม</label>
              <select value={category} onChange={(e) => setCategory(e.target.value as RepairItem["category"])} className={input}>
                {Object.entries(REPAIR_CATEGORY_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={label}>อาการ / รายละเอียด (ผู้เช่าเล่ามาทาง LINE — แอดมินเพิ่มข้อมูลให้ช่างได้)</label>
            <textarea
              rows={4}
              value={workNotes}
              onChange={(e) => setWorkNotes(e.target.value)}
              placeholder="ผู้เช่ายังไม่ได้เล่าอาการ — เช่น แอร์ห้องนอนไม่เย็น มีน้ำหยดที่ตัวเครื่อง เปิดแล้วมีเสียงดัง / สะดวกให้ช่างเข้าหลัง 17:00"
              className={input}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={label}>ความเร่งด่วน</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value as RepairItem["priority"])} className={input}>
                <option value="normal">ปกติ</option>
                <option value="urgent">ด่วน</option>
                <option value="emergency">ฉุกเฉิน</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={label}>นัดเข้าซ่อม (วัน / เวลา)</label>
              <input type="datetime-local" value={appointmentAt} onChange={(e) => setAppointmentAt(e.target.value)} className={input} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={label}>ชื่อช่าง</label>
              <input value={technicianName} onChange={(e) => setTechnicianName(e.target.value)} placeholder="เช่น ช่างสมชาย" className={input} />
            </div>
            <div>
              <label className={label}>เบอร์ช่าง</label>
              <input value={technicianPhone} onChange={(e) => setTechnicianPhone(e.target.value)} inputMode="tel" placeholder="08x-xxx-xxxx" className={input} />
            </div>
            <div>
              <label className={label}>ค่าใช้จ่าย (บาท)</label>
              <input type="number" min={0} value={cost} onChange={(e) => setCost(Math.max(0, Number(e.target.value) || 0))} className={input} />
            </div>
          </div>
        </div>

        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 p-4 border-t border-[var(--border)] bg-[var(--subtle)]">
          <div className="flex gap-2">
            <button type="button" onClick={copyForTechnician} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] text-xs font-semibold cursor-pointer">
              <Copy className="w-3.5 h-3.5" /> {copied ? "คัดลอกแล้ว ✓" : "คัดลอกส่งช่าง (LINE)"}
            </button>
            <button type="button" onClick={printWorkOrder} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] text-xs font-semibold cursor-pointer">
              <Printer className="w-3.5 h-3.5" /> พิมพ์ใบงาน
            </button>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={saving} onClick={() => save()} className="px-4 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] text-xs font-semibold cursor-pointer disabled:opacity-50">
              บันทึก
            </button>
            {repair.status === "pending" && (
              <button
                type="button"
                disabled={saving}
                onClick={() => save({ status: "in_progress" })}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                รับเรื่อง & ส่งช่าง ➔ กำลังซ่อม
              </button>
            )}
            {repair.status === "in_progress" && (
              <button
                type="button"
                disabled={saving}
                onClick={() => save({ status: "completed" })}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                ✓ ปิดงานซ่อม
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
