"use client";

import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, RefreshCw, UserCheck, UserX, Users, X } from "lucide-react";
import { requestStaff } from "@/lib/staff-client";
import { DatabaseService } from "@/lib/database.service";
import { PLAN_LABEL, staffLimitOf, STAFF_ACTIONS, STAFF_PAGES, STAFF_PAGE_IDS } from "@/lib/staff";
import { useAuth } from "@/lib/auth-context";

/**
 * จัดการบัญชีผู้ดูแล (เจ้าของหอเท่านั้น) — หน้า ตั้งค่าหอพัก → แท็บ "ผู้ดูแล & สิทธิ์"
 * ผู้ดูแลเข้าสู่ระบบด้วยเบอร์โทร + รหัสผ่าน ที่หน้าเข้าสู่ระบบเดียวกับเจ้าของ
 * สิทธิ์: ทำได้ทุกอย่างในสาขาที่ดูแล ยกเว้น รีเซ็ตระบบ / แก้บัญชีธนาคาร-พร้อมเพย์ / จัดการผู้ดูแล (src/lib/staff.ts)
 */

interface StaffRow {
  id: string;
  name: string;
  phone: string;
  active: boolean;
  branches: string[];
  /** null = ทุกหน้า (บัญชีเดิม) */
  pages?: string[] | null;
  perms?: string[];
  createdAt: string;
}
interface BranchOpt {
  id: string;
  name: string;
  plan?: string;
}

type FormState = {
  id?: string;
  name: string;
  phone: string;
  password: string;
  all: boolean;
  branches: string[];
  /** หน้าที่ให้เข้าได้ (ผู้ใช้ขอ 2026-12-04) */
  pages: string[];
  perms: string[];
};
// ค่าเริ่มต้นผู้ดูแลใหม่: งานหน้าหอ — ไม่เห็นแดชบอร์ดยอดเงิน / บัญชีรายรับ-รายจ่าย / บรอดแคสต์ / ตั้งค่า
const DEFAULT_STAFF_PAGES = ["room-grid", "daily", "meter", "invoices", "slips", "receipts", "tenants", "leases", "checkout", "cleaning", "repairs"];
const emptyForm = (): FormState => ({ name: "", phone: "", password: "", all: true, branches: [], pages: DEFAULT_STAFF_PAGES, perms: [] });
const pagesText = (pages?: string[] | null) =>
  !pages || pages.length >= STAFF_PAGE_IDS.length ? "ทุกหน้า" : `${pages.length}/${STAFF_PAGE_IDS.length} หน้า`;

export function StaffManager({ isOwner }: { isOwner: boolean }) {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [branches, setBranches] = useState<BranchOpt[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<FormState | null>(null);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const { currentUser } = useAuth();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await requestStaff("list");
      setStaff(r.staff || []);
      setBranches(r.branches || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOwner) void load();
  }, [isOwner, load]);

  /** โควตาผู้ดูแลของสาขา (ไม่นับคนที่กำลังแก้) — STARTER 0 · PRO 1 · ELITE ไม่จำกัด */
  const quotaOf = (b: BranchOpt, exceptId?: string) => {
    const limit = staffLimitOf(b.plan);
    const used = staff.filter(
      (s) => s.active && s.id !== exceptId && (s.branches.includes("all") || s.branches.includes(b.id))
    ).length;
    return { limit, used, plan: PLAN_LABEL[String(b.plan || "pro")] || String(b.plan || "PRO").toUpperCase() };
  };
  const quotaText = (b: BranchOpt, exceptId?: string) => {
    const q = quotaOf(b, exceptId);
    if (q.limit === 0) return `${q.plan} — เพิ่มผู้ดูแลไม่ได้`;
    if (q.limit === Infinity) return `${q.plan} — ไม่จำกัด (มี ${q.used} คน)`;
    return `${q.plan} — ผู้ดูแล ${q.used}/${q.limit} คน`;
  };

  const branchLabel = (ids: string[]) =>
    ids.includes("all") ? "ทุกสาขา (รวมสาขาที่เพิ่มทีหลัง)" : ids.map((id) => branches.find((b) => b.id === id)?.name || id).join(", ");

  const pageLabels = (ids: string[]) => ids.map((id) => STAFF_PAGES.find((p) => p.id === id)?.label || id).join(", ");
  const permLabels = (ids: string[]) => ids.map((id) => STAFF_ACTIONS.find((a) => a.id === id)?.label || id).join(", ");

  const save = async () => {
    if (!form) return;
    if (!form.id && !/^0[689]\d{8}$/.test(form.phone)) {
      setFormError("เบอร์โทรต้องเป็นเบอร์มือถือ 10 หลัก ขึ้นต้นด้วย 06, 08 หรือ 09");
      return;
    }
    if (form.pages.length === 0) {
      setFormError("เลือกหน้าที่ให้ผู้ดูแลเข้าได้อย่างน้อย 1 หน้า");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      const branchIds = form.all ? ["all"] : form.branches;
      if (form.id) {
        await requestStaff("update", {
          staffId: form.id,
          name: form.name,
          branches: branchIds,
          pages: form.pages,
          perms: form.perms,
          ...(form.password ? { password: form.password } : {}),
        });
        await DatabaseService.logActivity(
          "UPDATE",
          "SETTINGS",
          `แก้ไขบัญชีผู้ดูแล ${form.name} (${form.id}): สาขาที่ดูแล ${branchLabel(branchIds)} · หน้าที่เข้าได้ ${pageLabels(form.pages)}${form.perms.length ? ` · สิทธิ์เพิ่ม: ${permLabels(form.perms)}` : ""}${form.password ? " · เปลี่ยนรหัสผ่าน" : ""}`,
          undefined,
          { audit: true, entityId: form.id }
        );
      } else {
        const r = await requestStaff("create", { name: form.name, phone: form.phone, password: form.password, branches: branchIds, pages: form.pages, perms: form.perms });
        await DatabaseService.logActivity(
          "CREATE",
          "SETTINGS",
          `เพิ่มบัญชีผู้ดูแล ${form.name} (${r.id}) เบอร์ ${form.phone}: สาขาที่ดูแล ${branchLabel(branchIds)} · หน้าที่เข้าได้ ${pageLabels(form.pages)}${form.perms.length ? ` · สิทธิ์เพิ่ม: ${permLabels(form.perms)}` : ""}`,
          undefined,
          { audit: true, entityId: r.id }
        );
      }
      setForm(null);
      await load();
    } catch (e: any) {
      setFormError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (s: StaffRow) => {
    const next = !s.active;
    if (!window.confirm(next ? `เปิดบัญชี ${s.name} ให้เข้าใช้งานได้อีกครั้ง?` : `ปิดบัญชี ${s.name}? (เข้าสู่ระบบไม่ได้ ข้อมูลไม่หาย)`)) return;
    try {
      await requestStaff("update", { staffId: s.id, active: next });
      await DatabaseService.logActivity("UPDATE", "SETTINGS", `${next ? "เปิด" : "ปิด"}บัญชีผู้ดูแล ${s.name} (${s.id})`, undefined, {
        audit: true,
        entityId: s.id,
      });
      await load();
    } catch (e: any) {
      window.alert(e.message);
    }
  };

  if (!isOwner) {
    const myPages = currentUser?.allowedTabs;
    const myBank = Boolean(currentUser?.permissions?.canEditBankSettings);
    return (
      <div className="space-y-3 max-w-2xl text-xs">
        <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2">สิทธิ์ของบัญชีคุณ (ผู้ดูแล)</h3>
        <div className="p-3 rounded-xl bg-[var(--subtle)] border border-[var(--border)] space-y-1">
          <div>✅ หน้าที่เข้าได้: {myPages ? pageLabels(myPages) : "ทุกหน้า"}</div>
          <div>{myBank ? "✅ แก้บัญชีธนาคาร/พร้อมเพย์ได้" : "🚫 แก้บัญชีธนาคาร/พร้อมเพย์ไม่ได้"}</div>
          <div>
            {currentUser?.permissions?.canEditRentalMode
              ? "✅ เปลี่ยนประเภทการเช่าของสาขาได้"
              : "🚫 เปลี่ยนประเภทการเช่าของสาขาไม่ได้"}
          </div>
          <div>🚫 ปุ่มรีเซ็ตระบบ · จัดการบัญชีผู้ดูแล · แพ็กเกจ — เฉพาะเจ้าของ</div>
          <div className="text-[var(--muted)]">ทุกการแก้ไขถูกบันทึกไว้ว่าใครทำ</div>
        </div>
      </div>
    );
  }

  const input =
    "w-full px-3 py-2 rounded-xl bg-[var(--subtle)] border border-[var(--border)] text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-emerald-500/30";

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
        <h3 className="text-sm font-bold text-[var(--foreground)] flex items-center gap-2">
          <Users className="w-4 h-4" /> บัญชีผู้ดูแล ({staff.length})
        </h3>
        <div className="flex items-center gap-2">
          <button type="button" onClick={load} className="p-2 rounded-xl border border-[var(--border)] text-[var(--muted)] cursor-pointer" title="รีเฟรช">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              setForm(emptyForm());
              setFormError("");
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" /> เพิ่มผู้ดูแล
          </button>
        </div>
      </div>

      <div className="p-3 rounded-xl bg-blue-500/5 border border-blue-500/20 text-[11px] text-[var(--muted)] space-y-0.5">
        <div>• ผู้ดูแลเข้าสู่ระบบที่หน้าเดียวกับเจ้าของ ด้วย <b>เบอร์โทร + รหัสผ่าน</b> ที่ตั้งให้</div>
        <div>• เลือกได้ว่าผู้ดูแลแต่ละคน <b>เห็น/เข้าหน้าไหนได้บ้าง</b> (กด "แก้ไข") — หน้าที่ไม่ได้เลือกจะไม่ขึ้นในเมนูของผู้ดูแล</div>
        <div>• <b>รีเซ็ตระบบ</b> · <b>จัดการผู้ดูแล</b> · <b>แพ็กเกจ</b> เป็นของเจ้าของเท่านั้น · แก้บัญชีธนาคาร/พร้อมเพย์ เปิดให้ได้รายคน</div>
        <div>• ทุกการแก้ไขบันทึกไว้ว่าใครทำ (เจ้าของ หรือ ผู้ดูแลคนไหน)</div>
        <div>
          • จำนวนผู้ดูแลตามแพ็กเกจของสาขา: <b>STARTER</b> เพิ่มไม่ได้ · <b>PRO</b> สาขาละ 1 คน · <b>ELITE</b> ไม่จำกัด
        </div>
        {branches.length > 0 && (
          <div className="pt-1 flex flex-wrap gap-1.5">
            {branches.map((b) => (
              <span key={b.id} className="px-2 py-0.5 rounded-md bg-[var(--card)] border border-[var(--border)] text-[10px]">
                {b.name}: {quotaText(b)}
              </span>
            ))}
          </div>
        )}
      </div>

      {error && <div className="text-xs text-rose-600">{error}</div>}

      <div className="rounded-xl border border-[var(--border)] overflow-x-auto">
        <table className="w-full min-w-[640px] text-xs [&_th]:whitespace-nowrap">
          <thead className="bg-[var(--subtle)] text-[11px] text-[var(--muted)]">
            <tr>
              <th className="px-3 py-2.5 text-left font-semibold">ชื่อ</th>
              <th className="px-3 py-2.5 text-left font-semibold">เบอร์ (ใช้เข้าสู่ระบบ)</th>
              <th className="px-3 py-2.5 text-left font-semibold">สาขาที่ดูแล</th>
              <th className="px-3 py-2.5 text-left font-semibold">สิทธิ์</th>
              <th className="px-3 py-2.5 text-left font-semibold">สถานะ</th>
              <th className="px-3 py-2.5 text-right font-semibold">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {staff.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-[var(--muted)]">
                  {loading ? "กำลังโหลด..." : "ยังไม่มีบัญชีผู้ดูแล — กด \"เพิ่มผู้ดูแล\""}
                </td>
              </tr>
            ) : (
              staff.map((s) => (
                <tr key={s.id} className={s.active ? "" : "opacity-60"}>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold">{s.name}</div>
                    <div className="font-mono text-[10px] text-[var(--muted)]">{s.id}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">{s.phone}</td>
                  <td className="px-3 py-2.5">{branchLabel(s.branches)}</td>
                  <td className="px-3 py-2.5" title={s.pages ? pageLabels(s.pages) : "ทุกหน้า"}>
                    {pagesText(s.pages)}
                    {(s.perms || []).includes("bank") && <div className="text-[10px] text-amber-600">+ แก้บัญชีธนาคาร</div>}
                  </td>
                  <td className="px-3 py-2.5">
                    {s.active ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 font-bold text-[10px]">ใช้งานได้</span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 font-bold text-[10px]">ปิดบัญชี</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setForm({
                            id: s.id,
                            name: s.name,
                            phone: s.phone,
                            password: "",
                            all: s.branches.includes("all"),
                            branches: s.branches.filter((b) => b !== "all"),
                            pages: s.pages || STAFF_PAGE_IDS,
                            perms: s.perms || [],
                          });
                          setFormError("");
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-[11px] font-semibold cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" /> แก้ไข
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleActive(s)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                          s.active ? "border-rose-300 text-rose-600" : "border-emerald-300 text-emerald-600"
                        }`}
                      >
                        {s.active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                        {s.active ? "ปิด" : "เปิด"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="bg-[var(--card)] w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--border)] shadow-2xl p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h4 className="text-sm font-bold">{form.id ? `แก้ไขบัญชีผู้ดูแล ${form.id}` : "เพิ่มบัญชีผู้ดูแล"}</h4>
              <button type="button" onClick={() => setForm(null)} className="p-1 rounded-lg text-[var(--muted)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">ชื่อผู้ดูแล *</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} placeholder="เช่น สมชาย (แม่บ้าน)" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">เบอร์โทร (ใช้เข้าสู่ระบบ) *</span>
              <input
                value={form.phone}
                disabled={Boolean(form.id)}
                onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/[^0-9]/g, "").slice(0, 10) })}
                className={
                  input +
                  " font-mono disabled:opacity-50" +
                  (!form.id && form.phone && !/^0([689]\d{0,8})?$/.test(form.phone) ? " border-rose-500" : "")
                }
                placeholder="08xxxxxxxx"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                autoComplete="off"
              />
              {!form.id && form.phone && (() => {
                if (!/^0[689]/.test(form.phone) && form.phone.length >= 2)
                  return <span className="text-[10px] text-rose-500">ต้องเป็นเบอร์มือถือ ขึ้นต้นด้วย 06, 08 หรือ 09</span>;
                if (form.phone.length < 10)
                  return <span className="text-[10px] text-[var(--muted)]">กรอกตัวเลขอีก {10 - form.phone.length} หลัก</span>;
                return null;
              })()}
              {form.id && <span className="text-[10px] text-[var(--muted)]">เปลี่ยนเบอร์ไม่ได้ — ถ้าเปลี่ยนเบอร์ ให้ปิดบัญชีเดิมแล้วเพิ่มใหม่</span>}
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">{form.id ? "รหัสผ่านใหม่ (เว้นว่าง = ไม่เปลี่ยน)" : "รหัสผ่าน * (อย่างน้อย 6 ตัว)"}</span>
              <input type="text" autoComplete="off" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={input} />
            </label>
            <div className="space-y-1.5">
              <span className="font-semibold">สาขาที่ให้ดูแล *</span>
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--subtle)] border border-[var(--border)] cursor-pointer">
                <input type="checkbox" checked={form.all} onChange={(e) => setForm({ ...form, all: e.target.checked })} />
                <span>ทุกสาขา (รวมสาขาที่เพิ่มทีหลัง)</span>
              </label>
              {!form.all && (
                <div className="space-y-1 pl-1">
                  {branches.length === 0 && <div className="text-[var(--muted)]">ยังไม่มีสาขา</div>}
                  {branches.map((b) => {
                    const q = quotaOf(b, form.id);
                    const full = q.used >= q.limit && !form.branches.includes(b.id);
                    return (
                    <label key={b.id} className={`flex items-center gap-2 ${full ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}>
                      <input
                        type="checkbox"
                        disabled={full}
                        checked={form.branches.includes(b.id)}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            branches: e.target.checked ? [...form.branches, b.id] : form.branches.filter((x) => x !== b.id),
                          })
                        }
                      />
                      <span>
                        {b.name} <span className="font-mono text-[var(--muted)]">{b.id}</span>
                        <span className={`ml-1.5 text-[10px] ${full ? "text-rose-600" : "text-[var(--muted)]"}`}>({quotaText(b, form.id)})</span>
                      </span>
                    </label>
                    );
                  })}
                </div>
              )}
            </div>
            {/* สิทธิ์: หน้าที่ให้เห็น/เข้าได้ (ผู้ใช้ขอ 2026-12-04) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold">หน้าที่ให้เห็น / จัดการได้ *</span>
                <span className="flex gap-2 text-[10px]">
                  <button type="button" onClick={() => setForm({ ...form, pages: STAFF_PAGE_IDS })} className="text-emerald-600 underline cursor-pointer">
                    เลือกทั้งหมด
                  </button>
                  <button type="button" onClick={() => setForm({ ...form, pages: [] })} className="text-[var(--muted)] underline cursor-pointer">
                    ล้าง
                  </button>
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto rounded-xl border border-[var(--border)] p-2.5 space-y-2">
                {Array.from(new Set(STAFF_PAGES.map((p) => p.group))).map((g) => (
                  <div key={g} className="space-y-1">
                    <div className="text-[10px] font-bold text-[var(--muted)]">{g}</div>
                    {STAFF_PAGES.filter((p) => p.group === g).map((p) => (
                      <label key={p.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.pages.includes(p.id)}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              pages: e.target.checked ? [...form.pages, p.id] : form.pages.filter((x) => x !== p.id),
                            })
                          }
                        />
                        <span>{p.label}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
              <div className="space-y-1 pt-1">
                <span className="font-semibold">สิทธิ์เพิ่มเติม</span>
                {STAFF_ACTIONS.map((a) => (
                  <label key={a.id} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.perms.includes(a.id)}
                      onChange={(e) =>
                        setForm({ ...form, perms: e.target.checked ? [...form.perms, a.id] : form.perms.filter((x) => x !== a.id) })
                      }
                    />
                    <span>{a.label}</span>
                  </label>
                ))}
              </div>
              <div className="text-[10px] text-[var(--muted)]">มีผลเมื่อผู้ดูแลเข้าสู่ระบบครั้งถัดไป</div>
            </div>

            {formError && <div className="text-rose-600 font-semibold">{formError}</div>}
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" onClick={() => setForm(null)} className="px-4 py-2 rounded-xl bg-[var(--subtle)] font-medium cursor-pointer">
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={save}
                disabled={busy}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold disabled:opacity-40 cursor-pointer"
              >
                {busy ? "กำลังบันทึก..." : "บันทึก"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
