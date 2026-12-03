"use client";

import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, RefreshCw, UserCheck, UserX, Users, X } from "lucide-react";
import { requestStaff } from "@/lib/staff-client";
import { DatabaseService } from "@/lib/database.service";
import { PLAN_LABEL, staffLimitOf } from "@/lib/staff";

/**
 * จัดการบัญชีลูกน้อง (เจ้าของหอเท่านั้น) — หน้า ตั้งค่าหอพัก → แท็บ "ลูกน้อง & สิทธิ์"
 * ลูกน้องเข้าสู่ระบบด้วยเบอร์โทร + รหัสผ่าน ที่หน้าเข้าสู่ระบบเดียวกับเจ้าของ
 * สิทธิ์: ทำได้ทุกอย่างในสาขาที่ดูแล ยกเว้น รีเซ็ตระบบ / แก้บัญชีธนาคาร-พร้อมเพย์ / จัดการลูกน้อง (src/lib/staff.ts)
 */

interface StaffRow {
  id: string;
  name: string;
  phone: string;
  active: boolean;
  branches: string[];
  createdAt: string;
}
interface BranchOpt {
  id: string;
  name: string;
  plan?: string;
}

type FormState = { id?: string; name: string; phone: string; password: string; all: boolean; branches: string[] };
const emptyForm = (): FormState => ({ name: "", phone: "", password: "", all: true, branches: [] });

export function StaffManager({ isOwner }: { isOwner: boolean }) {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [branches, setBranches] = useState<BranchOpt[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<FormState | null>(null);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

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

  /** โควตาลูกน้องของสาขา (ไม่นับคนที่กำลังแก้) — STARTER 0 · PRO 1 · ELITE ไม่จำกัด */
  const quotaOf = (b: BranchOpt, exceptId?: string) => {
    const limit = staffLimitOf(b.plan);
    const used = staff.filter(
      (s) => s.active && s.id !== exceptId && (s.branches.includes("all") || s.branches.includes(b.id))
    ).length;
    return { limit, used, plan: PLAN_LABEL[String(b.plan || "pro")] || String(b.plan || "PRO").toUpperCase() };
  };
  const quotaText = (b: BranchOpt, exceptId?: string) => {
    const q = quotaOf(b, exceptId);
    if (q.limit === 0) return `${q.plan} — เพิ่มลูกน้องไม่ได้`;
    if (q.limit === Infinity) return `${q.plan} — ไม่จำกัด (มี ${q.used} คน)`;
    return `${q.plan} — ลูกน้อง ${q.used}/${q.limit} คน`;
  };

  const branchLabel = (ids: string[]) =>
    ids.includes("all") ? "ทุกสาขา (รวมสาขาที่เพิ่มทีหลัง)" : ids.map((id) => branches.find((b) => b.id === id)?.name || id).join(", ");

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setFormError("");
    try {
      const branchIds = form.all ? ["all"] : form.branches;
      if (form.id) {
        await requestStaff("update", {
          staffId: form.id,
          name: form.name,
          branches: branchIds,
          ...(form.password ? { password: form.password } : {}),
        });
        await DatabaseService.logActivity(
          "UPDATE",
          "SETTINGS",
          `แก้ไขบัญชีลูกน้อง ${form.name} (${form.id}): สาขาที่ดูแล ${branchLabel(branchIds)}${form.password ? " · เปลี่ยนรหัสผ่าน" : ""}`,
          undefined,
          { audit: true, entityId: form.id }
        );
      } else {
        const r = await requestStaff("create", { name: form.name, phone: form.phone, password: form.password, branches: branchIds });
        await DatabaseService.logActivity(
          "CREATE",
          "SETTINGS",
          `เพิ่มบัญชีลูกน้อง ${form.name} (${r.id}) เบอร์ ${form.phone}: สาขาที่ดูแล ${branchLabel(branchIds)}`,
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
      await DatabaseService.logActivity("UPDATE", "SETTINGS", `${next ? "เปิด" : "ปิด"}บัญชีลูกน้อง ${s.name} (${s.id})`, undefined, {
        audit: true,
        entityId: s.id,
      });
      await load();
    } catch (e: any) {
      window.alert(e.message);
    }
  };

  if (!isOwner) {
    return (
      <div className="space-y-3 max-w-2xl text-xs">
        <h3 className="text-sm font-bold text-[var(--foreground)] border-b border-[var(--border)] pb-2">สิทธิ์ของบัญชีคุณ (ลูกน้อง)</h3>
        <div className="p-3 rounded-xl bg-[var(--subtle)] border border-[var(--border)] space-y-1">
          <div>✅ ทำได้ทุกอย่างในสาขาที่เจ้าของให้ดูแล</div>
          <div>🚫 ปุ่มรีเซ็ตระบบ · แก้บัญชีธนาคาร/พร้อมเพย์ · จัดการบัญชีลูกน้อง — เฉพาะเจ้าของ</div>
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
          <Users className="w-4 h-4" /> บัญชีลูกน้อง ({staff.length})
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
            <Plus className="w-4 h-4" /> เพิ่มลูกน้อง
          </button>
        </div>
      </div>

      <div className="p-3 rounded-xl bg-blue-500/5 border border-blue-500/20 text-[11px] text-[var(--muted)] space-y-0.5">
        <div>• ลูกน้องเข้าสู่ระบบที่หน้าเดียวกับเจ้าของ ด้วย <b>เบอร์โทร + รหัสผ่าน</b> ที่ตั้งให้</div>
        <div>• ทำได้ทุกอย่างในสาขาที่ดูแล ยกเว้น <b>รีเซ็ตระบบ</b> และ <b>แก้บัญชีธนาคาร/พร้อมเพย์</b></div>
        <div>• ทุกการแก้ไขบันทึกไว้ว่าใครทำ (เจ้าของ หรือ ลูกน้องคนไหน)</div>
        <div>
          • จำนวนลูกน้องตามแพ็กเกจของสาขา: <b>STARTER</b> เพิ่มไม่ได้ · <b>PRO</b> สาขาละ 1 คน · <b>ELITE</b> ไม่จำกัด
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

      <div className="rounded-xl border border-[var(--border)] overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-[var(--subtle)] text-[11px] text-[var(--muted)]">
            <tr>
              <th className="px-3 py-2.5 text-left font-semibold">ชื่อ</th>
              <th className="px-3 py-2.5 text-left font-semibold">เบอร์ (ใช้เข้าสู่ระบบ)</th>
              <th className="px-3 py-2.5 text-left font-semibold">สาขาที่ดูแล</th>
              <th className="px-3 py-2.5 text-left font-semibold">สถานะ</th>
              <th className="px-3 py-2.5 text-right font-semibold">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {staff.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-[var(--muted)]">
                  {loading ? "กำลังโหลด..." : "ยังไม่มีบัญชีลูกน้อง — กด \"เพิ่มลูกน้อง\""}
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
          <div className="bg-[var(--card)] w-full max-w-md rounded-2xl border border-[var(--border)] shadow-2xl p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h4 className="text-sm font-bold">{form.id ? `แก้ไขบัญชีลูกน้อง ${form.id}` : "เพิ่มบัญชีลูกน้อง"}</h4>
              <button type="button" onClick={() => setForm(null)} className="p-1 rounded-lg text-[var(--muted)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">ชื่อลูกน้อง *</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} placeholder="เช่น สมชาย (แม่บ้าน)" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">เบอร์โทร (ใช้เข้าสู่ระบบ) *</span>
              <input
                value={form.phone}
                disabled={Boolean(form.id)}
                onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/[^0-9]/g, "") })}
                className={input + " font-mono disabled:opacity-50"}
                placeholder="08xxxxxxxx"
                inputMode="numeric"
              />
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
