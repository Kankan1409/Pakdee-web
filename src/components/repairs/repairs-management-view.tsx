"use client";

import React, { useState } from "react";
import { RepairItem, Room } from "@/types/dormitory";
import {
  Wrench,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Flame,
  Search,
  Filter,
  DollarSign,
  User,
  Image as ImageIcon,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { RepairWorkOrderModal, formatRepairDate, repairReporter } from "@/components/repairs/repair-work-order-modal";

interface RepairsManagementViewProps {
  repairs: RepairItem[];
  rooms: Room[];
  onAddRepair: (repair: Omit<RepairItem, "id" | "reportedAt">) => void;
  onUpdateStatus: (id: string, status: RepairItem["status"]) => void;
  /** บันทึกใบงานช่าง (ช่าง, นัดซ่อม, รายละเอียด, สถานะ) */
  onUpdateRepair?: (id: string, patch: Partial<Omit<RepairItem, "id">>) => Promise<void> | void;
  branchName?: string;
}

export function RepairsManagementView({
  repairs,
  rooms,
  onAddRepair,
  onUpdateStatus,
  onUpdateRepair,
  branchName = "หอพัก",
}: RepairsManagementViewProps) {
  const [workOrder, setWorkOrder] = useState<RepairItem | null>(null);
  const [activeTab, setActiveTab] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  // New repair form state
  const [roomNumber, setRoomNumber] = useState<string>(rooms[0]?.roomNumber || "");
  const [category, setCategory] = useState<RepairItem["category"]>("air");
  const [title, setTitle] = useState<string>("");
  const [description, setDescription] = useState<string>("");
  const [priority, setPriority] = useState<RepairItem["priority"]>("normal");
  const [cost, setCost] = useState<number>(0);
  const [technicianName, setTechnicianName] = useState<string>("");

  // Counts
  const pendingCount = repairs.filter((r) => r.status === "pending").length;
  const inProgressCount = repairs.filter((r) => r.status === "in_progress").length;
  const completedCount = repairs.filter((r) => r.status === "completed").length;
  // ค่าซ่อมของงานที่เสร็จแล้ว แยกจากยอดประมาณการของงานที่ยังไม่เสร็จ
  const sumCost = (items: RepairItem[]) => items.reduce((acc, r) => acc + (Number(r.cost) || 0), 0);
  const completedCost = sumCost(repairs.filter((r) => r.status === "completed"));
  const openCost = sumCost(repairs.filter((r) => r.status !== "completed"));

  // Filtered
  const filtered = repairs.filter((r) => {
    if (activeTab === "open" && r.status === "completed") return false;
    if (activeTab === "pending" && r.status !== "pending") return false;
    if (activeTab === "in_progress" && r.status !== "in_progress") return false;
    if (activeTab === "completed" && r.status !== "completed") return false;
    if (selectedCategory !== "all" && r.category !== selectedCategory) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        r.roomNumber.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
      );
    }
    return true;
  })
    // เรื่องใหม่ (รอดำเนินการ) ขึ้นก่อน แล้วกำลังซ่อม แล้วเสร็จ · ในกลุ่มเดียวกันใหม่สุดก่อน
    .sort((a, b) => {
      const order = { pending: 0, in_progress: 1, completed: 2 } as const;
      return order[a.status] - order[b.status] || String(b.id).localeCompare(String(a.id), undefined, { numeric: true });
    });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddRepair({
      roomNumber,
      category,
      title,
      description,
      priority,
      status: "pending",
      cost,
      technicianName: technicianName || undefined,
    });
    setTitle("");
    setDescription("");
    setCost(0);
    setTechnicianName("");
    setIsModalOpen(false);
  };

  const getCategoryLabel = (cat: RepairItem["category"]) => {
    switch (cat) {
      case "air":
        return "❄️ เครื่องปรับอากาศ";
      case "plumbing":
        return "💧 ระบบประปา/สุขภัณฑ์";
      case "electric":
        return "⚡ ไฟฟ้า/แสงสว่าง";
      case "furniture":
        return "🪑 เฟอร์นิเจอร์/ประตู";
      default:
        return "🔧 งานซ่อมทั่วไป";
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[var(--card)] p-5 rounded-2xl border border-[var(--border)] shadow-sm">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-500 border border-amber-500/20 flex items-center justify-center font-bold">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[var(--foreground)] tracking-tight">
                แจ้งซ่อม & งานซ่อมบำรุง (Maintenance)
              </h1>
              <p className="text-xs text-[var(--muted)]">
                ติดตามคำร้องแจ้งซ่อมจากผู้เช่า มอบหมายงานช่าง และควบคุมค่าใช้จ่าย
              </p>
            </div>
          </div>
        </div>

        <button
          onClick={() => setIsModalOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-medium shadow-md shadow-emerald-500/20 transition cursor-pointer text-sm"
        >
          <Plus className="w-4 h-4" />
          <span>แจ้งซ่อมใหม่</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div
          onClick={() => setActiveTab("all")}
          className={`p-4 rounded-2xl border transition cursor-pointer ${
            activeTab === "all"
              ? "bg-slate-100 dark:bg-slate-800 border-slate-400 dark:border-slate-600 ring-2 ring-emerald-500/30"
              : "bg-[var(--card)] border-[var(--border)] hover:border-slate-300"
          }`}
        >
          <div className="text-xs text-[var(--muted)] font-medium">คำร้องทั้งหมด</div>
          <div className="text-2xl font-bold text-[var(--foreground)] mt-1">{repairs.length}</div>
          <div className="text-[11px] text-[var(--muted)] mt-1">
            รวมทุกสถานะ{openCost > 0 ? ` · ประมาณการงานที่ยังไม่เสร็จ ฿${openCost.toLocaleString()}` : ""}
          </div>
        </div>

        <div
          onClick={() => setActiveTab("pending")}
          className={`p-4 rounded-2xl border transition cursor-pointer ${
            activeTab === "pending"
              ? "bg-rose-500/10 border-rose-400 ring-2 ring-rose-500/30"
              : "bg-[var(--card)] border-[var(--border)] hover:border-rose-300"
          }`}
        >
          <div className="text-xs text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            <span>รอดำเนินการ</span>
          </div>
          <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">{pendingCount}</div>
          <div className="text-[11px] text-[var(--muted)] mt-1">ยังไม่มอบหมายช่าง</div>
        </div>

        <div
          onClick={() => setActiveTab("in_progress")}
          className={`p-4 rounded-2xl border transition cursor-pointer ${
            activeTab === "in_progress"
              ? "bg-amber-500/10 border-amber-400 ring-2 ring-amber-500/30"
              : "bg-[var(--card)] border-[var(--border)] hover:border-amber-300"
          }`}
        >
          <div className="text-xs text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1.5">
            <Wrench className="w-3.5 h-3.5" />
            <span>กำลังดำเนินการ</span>
          </div>
          <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">{inProgressCount}</div>
          <div className="text-[11px] text-[var(--muted)] mt-1">ช่างกำลังเข้าตรวจเช็ค</div>
        </div>

        <div
          onClick={() => setActiveTab("completed")}
          className={`p-4 rounded-2xl border transition cursor-pointer ${
            activeTab === "completed"
              ? "bg-emerald-500/10 border-emerald-400 ring-2 ring-emerald-500/30"
              : "bg-[var(--card)] border-[var(--border)] hover:border-emerald-300"
          }`}
        >
          <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>เสร็จสิ้นแล้ว</span>
          </div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{completedCount}</div>
          <div className="text-[11px] text-[var(--muted)] mt-1">ค่าซ่อมรวม ฿{completedCost.toLocaleString()}</div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-[var(--card)] p-3 rounded-2xl border border-[var(--border)]">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
          <input
            type="text"
            placeholder="ค้นหาห้อง, อาการแจ้งซ่อม..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] placeholder-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
          {/* กรองตามสถานะงาน: ยังไม่เสร็จ / เสร็จแล้ว ฯลฯ */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--subtle)] border border-[var(--border)] shrink-0">
            {[
              { id: "all", label: "ทั้งหมด", count: repairs.length },
              { id: "open", label: "ยังไม่เสร็จ", count: pendingCount + inProgressCount },
              { id: "pending", label: "รอรับเรื่อง", count: pendingCount },
              { id: "in_progress", label: "กำลังซ่อม", count: inProgressCount },
              { id: "completed", label: "เสร็จแล้ว", count: completedCount },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveTab(s.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                  activeTab === s.id
                    ? "bg-[var(--card)] text-[var(--foreground)] shadow-sm border border-[var(--border)]"
                    : "text-[var(--muted)] hover:text-[var(--foreground)]"
                }`}
              >
                {s.label} ({s.count})
              </button>
            ))}
          </div>
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] focus:outline-none"
          >
            <option value="all">ทุกหมวดหมู่งานซ่อม</option>
            <option value="air">แอร์ / ระบบปรับอากาศ</option>
            <option value="plumbing">ระบบประปา / ห้องน้ำ</option>
            <option value="electric">ระบบไฟฟ้า / แสงสว่าง</option>
            <option value="furniture">เฟอร์นิเจอร์ / ประตู</option>
            <option value="other">งานซ่อมทั่วไป</option>
          </select>
        </div>
      </div>

      {/* Repairs Table */}
      {filtered.length === 0 ? (
        <div className="p-12 text-center bg-[var(--card)] rounded-2xl border border-[var(--border)]">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-[var(--muted)] flex items-center justify-center mx-auto mb-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-500" />
          </div>
          <h3 className="text-sm font-semibold text-[var(--foreground)]">ไม่มีรายการแจ้งซ่อมในหมวดนี้</h3>
          <p className="text-xs text-[var(--muted)] mt-1">ระบบพร้อมรับแจ้งซ่อมใหม่ได้ตลอดเวลา</p>
        </div>
      ) : (
        <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] shadow-sm overflow-x-auto">
          <table className="w-full text-xs min-w-[900px] table-fixed">
            <colgroup>
              <col className="w-[88px]" />
              <col />
              <col className="w-[150px]" />
              <col className="w-[64px]" />
              <col className="w-[140px]" />
              <col className="w-[150px]" />
              <col className="w-[130px]" />
              <col className="w-[110px]" />
            </colgroup>
            <thead className="bg-[var(--subtle)] text-[11px] text-[var(--muted)] border-b border-[var(--border)]">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">ห้อง</th>
                <th className="px-4 py-3 text-left font-semibold">งานซ่อม</th>
                <th className="px-4 py-3 text-left font-semibold">ผู้แจ้ง</th>
                <th className="px-2 py-3 text-center font-semibold">รูป</th>
                <th className="px-4 py-3 text-left font-semibold">แจ้งเมื่อ</th>
                <th className="px-4 py-3 text-left font-semibold">ช่าง / นัดซ่อม</th>
                <th className="px-4 py-3 text-left font-semibold">สถานะ</th>
                <th className="px-4 py-3 text-right font-semibold"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-[var(--foreground)]">
              {filtered.map((item) => {
                const reporter = repairReporter(item, rooms);
                const statusStyle =
                  item.status === "pending"
                    ? { dot: "bg-rose-500", text: "text-rose-600 dark:text-rose-400", label: "รอรับเรื่อง" }
                    : item.status === "in_progress"
                      ? { dot: "bg-amber-500", text: "text-amber-600 dark:text-amber-400", label: "กำลังซ่อม" }
                      : { dot: "bg-emerald-500", text: "text-emerald-600 dark:text-emerald-400", label: "เสร็จแล้ว" };
                return (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    {/* ห้อง + เลขที่ */}
                    <td className="px-4 py-3 align-middle">
                      <div className="inline-block px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold">{item.roomNumber}</div>
                      <div className="text-[10px] text-[var(--muted)] font-mono mt-1">{item.id}</div>
                    </td>
                    {/* งานซ่อม: อาการ + หมวด + รายละเอียด */}
                    <td className="px-4 py-3 align-middle">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {item.priority !== "normal" && (
                          <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 inline-flex items-center gap-0.5">
                            <Flame className="w-3 h-3" /> {item.priority === "emergency" ? "ฉุกเฉิน" : "ด่วน"}
                          </span>
                        )}
                        <span className="font-semibold truncate">{item.title}</span>
                      </div>
                      <div className="text-[11px] text-[var(--muted)] truncate mt-0.5" title={item.workNotes || ""}>
                        {getCategoryLabel(item.category)}
                        {item.workNotes ? ` · ${item.workNotes}` : ""}
                      </div>
                    </td>
                    {/* ผู้แจ้ง */}
                    <td className="px-4 py-3 align-middle">
                      <div className="font-medium truncate">
                        {reporter.name}
                        {reporter.viaLine && <span className="ml-1 text-[9px] font-bold text-emerald-600">LINE</span>}
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">{reporter.phone}</div>
                    </td>
                    {/* รูป */}
                    <td className="px-2 py-3 align-middle text-center">
                      {item.photos && item.photos.length > 0 ? (
                        <a
                          href={item.photos[0]}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="relative inline-block w-10 h-10 rounded-lg overflow-hidden border border-[var(--border)] hover:ring-2 hover:ring-emerald-500 align-middle"
                          title="กดเพื่อดูรูปเต็ม"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={item.photos[0]} alt="รูปแจ้งซ่อม" className="w-full h-full object-cover" />
                          {item.photos.length > 1 && (
                            <span className="absolute bottom-0 right-0 px-1 text-[9px] font-bold bg-black/70 text-white rounded-tl">
                              +{item.photos.length - 1}
                            </span>
                          )}
                        </a>
                      ) : (
                        <span className="text-[var(--muted)]">—</span>
                      )}
                    </td>
                    {/* แจ้งเมื่อ */}
                    <td className="px-4 py-3 align-middle text-[var(--muted)] whitespace-nowrap">{formatRepairDate(item.reportedAt)}</td>
                    {/* ช่าง / นัดซ่อม */}
                    <td className="px-4 py-3 align-middle">
                      {item.technicianName ? (
                        <>
                          <div className="font-medium truncate">{item.technicianName}</div>
                          <div className="text-[11px] text-[var(--muted)] truncate">
                            {item.appointmentAt ? `นัด ${formatRepairDate(item.appointmentAt)}` : item.technicianPhone || ""}
                          </div>
                        </>
                      ) : (
                        <span className="text-[var(--muted)]">—</span>
                      )}
                    </td>
                    {/* สถานะ */}
                    <td className="px-4 py-3 align-middle">
                      <div className={`flex items-center gap-1.5 font-semibold ${statusStyle.text}`}>
                        <span className={`w-2 h-2 rounded-full ${statusStyle.dot}`} />
                        {statusStyle.label}
                      </div>
                      {item.status === "completed" && item.completedAt && (
                        <div className="text-[10px] text-[var(--muted)] mt-0.5 whitespace-nowrap">{formatRepairDate(item.completedAt)}</div>
                      )}
                    </td>
                    {/* จัดการ */}
                    <td className="px-4 py-3 align-middle text-right">
                      {onUpdateRepair ? (
                        <button
                          onClick={() => setWorkOrder(item)}
                          className={`w-full px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition ${
                            item.status === "pending"
                              ? "bg-rose-600 hover:bg-rose-700 text-white"
                              : "border border-[var(--border)] hover:bg-[var(--subtle)] text-[var(--foreground)]"
                          }`}
                        >
                          {item.status === "pending" ? "รับเรื่อง" : "ดูใบงาน"}
                        </button>
                      ) : item.status !== "completed" ? (
                        <button
                          onClick={() => onUpdateStatus(item.id, item.status === "pending" ? "in_progress" : "completed")}
                          className="w-full px-3 py-1.5 rounded-lg border border-[var(--border)] font-semibold cursor-pointer"
                        >
                          {item.status === "pending" ? "รับงาน" : "ปิดงาน"}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {workOrder && onUpdateRepair && (
        <RepairWorkOrderModal
          repair={workOrder}
          rooms={rooms}
          branchName={branchName}
          onClose={() => setWorkOrder(null)}
          onSave={(patch) => onUpdateRepair(workOrder.id, patch)}
        />
      )}

      {/* New Repair Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] w-full max-w-lg shadow-2xl animate-in fade-in zoom-in-95 duration-200 max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <div className="flex items-center justify-between p-4 border-b border-[var(--border)] bg-[var(--subtle)]">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-emerald-600" />
                <h3 className="font-bold text-sm text-[var(--foreground)]">บันทึกแจ้งซ่อมใหม่</h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-[var(--muted)] hover:text-[var(--foreground)] text-xs p-1"
              >
                ✕ ปิด
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">
                    ห้องที่แจ้งซ่อม *
                  </label>
                  <select
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                  >
                    {rooms.map((r) => (
                      <option key={r.id} value={r.roomNumber}>
                        ห้อง {r.roomNumber} ({r.type})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">
                    หมวดหมู่ *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as RepairItem["category"])}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                  >
                    <option value="air">❄️ แอร์</option>
                    <option value="plumbing">💧 ประปา/ห้องน้ำ</option>
                    <option value="electric">⚡ ไฟฟ้า</option>
                    <option value="furniture">🪑 เฟอร์นิเจอร์</option>
                    <option value="other">🔧 งานซ่อมทั่วไป</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">
                  หัวข้อแจ้งซ่อม *
                </label>
                <input
                  type="text"
                  required
                  placeholder="เช่น แอร์ไม่เย็น, ก๊อกน้ำหยด, ลูกบิดประตูหลวม"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">
                  รายละเอียดอาการ
                </label>
                <textarea
                  rows={3}
                  placeholder="ระบุอาการอย่างละเอียดเพื่อให้ช่างเตรียมเครื่องมือได้ตรงจุด..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">
                    ความเร่งด่วน
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as RepairItem["priority"])}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                  >
                    <option value="normal">ปกติ (1-2 วัน)</option>
                    <option value="urgent">⚡ ด่วน (ภายในวันนี้)</option>
                    <option value="emergency">🚨 ฉุกเฉินทันที</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">
                    ประมาณการค่าใช้จ่าย (บาท)
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={cost}
                    onChange={(e) => setCost(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--muted)] mb-1">
                  ชื่อช่างผู้รับผิดชอบ (ถ้ามี)
                </label>
                <input
                  type="text"
                  placeholder="เช่น ช่างสมหมาย, ช่างประจำหอ"
                  value={technicianName}
                  onChange={(e) => setTechnicianName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-[var(--muted)] hover:bg-[var(--subtle)]"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-500/20"
                >
                  บันทึกแจ้งซ่อม
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
